"use server";

import { getCurrentUser } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { randomBytes } from "crypto";
import prisma from "@/lib/prisma";
import { sendAgentCredentialsEmail, sendAgentInvitationEmail } from "@/lib/email";
import { auth } from "@/lib/auth";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

// ─────────────────────────────────────────────
// inviteAgent
// ─────────────────────────────────────────────

export type AgentRoles = { canScan: boolean; canSell: boolean };

export async function inviteAgent(
    eventId: string,
    userEmail: string,
    roles: AgentRoles = { canScan: true, canSell: false },
    name?: string,
) {
    const caller = await getCurrentUser();
    if (!caller) return { error: "Non authentifié" };

    if (!roles.canScan && !roles.canSell) {
        return { error: "Choisissez au moins un rôle." };
    }

    if (caller.role !== "ORGANIZER" && caller.role !== "ADMIN") {
        return { error: "Accès refusé" };
    }

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event) return { error: "Évènement introuvable" };

    if (caller.role !== "ADMIN" && event.organizerId !== caller.id) {
        return { error: "Accès refusé" };
    }

    const email = userEmail.trim().toLowerCase();
    const target = await prisma.user.findUnique({ where: { email } });
    if (!target) return createAgentAccount(event, caller, email, roles, name);

    if (target.id === event.organizerId) {
        return { error: "L'organisateur ne peut pas être son propre agent" };
    }

    const existing = await prisma.eventAgent.findUnique({
        where: { eventId_userId: { eventId, userId: target.id } },
    });
    if (existing) return { error: "Cet utilisateur est déjà agent de cet évènement" };

    const token = randomBytes(32).toString("hex");

    await prisma.eventAgent.create({
        data: { eventId, userId: target.id, token, canScan: roles.canScan, canSell: roles.canSell },
    });

    const eventDate = format(new Date(event.startDate), "d MMMM yyyy", {
        locale: fr,
    });

    void sendAgentInvitationEmail({
        to: target.email,
        recipientName: target.name ?? target.email,
        eventTitle: event.title,
        eventDate,
        eventLocation: event.location,
        eventType: event.eventType,
        organizerName: caller.name ?? caller.email,
        token,
    }).catch(console.error);

    revalidatePath(`/dashboard/events/${eventId}`);
    return { success: true };
}

// ─────────────────────────────────────────────
// createAgentAccount — la personne invitée n'a pas encore de compte :
// on le crée (email vérifié, mot de passe provisoire généré ici, jamais
// affiché ni loggé), l'accès est actif d'emblée et les identifiants
// partent par email.
// ─────────────────────────────────────────────

async function createAgentAccount(
    event: { id: string; title: string; startDate: Date },
    caller: { name: string | null; email: string },
    email: string,
    roles: AgentRoles,
    name?: string,
) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Email invalide" };

    const temporaryPassword = randomBytes(12).toString("base64url");
    const displayName = name?.trim() || email.split("@")[0];

    // Appel serveur sans requête HTTP : le plugin admin ne vérifie pas de
    // permission ici, les droits de l'appelant ont été vérifiés plus haut.
    const created = await auth.api.createUser({
        body: {
            email,
            password: temporaryPassword,
            name: displayName,
            role: "USER" as "user",
            data: { emailVerified: true, newsletterOptIn: false },
        },
    });
    if (!created?.user) return { error: "Impossible de créer le compte." };

    await prisma.eventAgent.create({
        data: {
            eventId: event.id,
            userId: created.user.id,
            token: randomBytes(32).toString("hex"),
            status: "CONFIRMED",
            canScan: roles.canScan,
            canSell: roles.canSell,
        },
    });

    try {
        await sendAgentCredentialsEmail({
            to: email,
            recipientName: displayName,
            email,
            temporaryPassword,
            eventTitle: event.title,
            eventDate: format(new Date(event.startDate), "d MMMM yyyy", { locale: fr }),
            organizerName: caller.name ?? caller.email,
            canScan: roles.canScan,
            canSell: roles.canSell,
        });
    } catch (err) {
        console.error("[agent] Envoi des identifiants impossible", { email, err });
        revalidatePath(`/dashboard/events/${event.id}`);
        return {
            error: "Compte créé et accès actif, mais l'email n'a pas pu partir. La personne peut se connecter via « Mot de passe oublié ».",
        };
    }

    revalidatePath(`/dashboard/events/${event.id}`);
    return { success: true, accountCreated: true };
}

// ─────────────────────────────────────────────
// confirmAgent
// ─────────────────────────────────────────────

export async function confirmAgent(token: string) {
    const dbUser = await getCurrentUser();
    if (!dbUser) return { error: "Non authentifié" };

    const agent = await prisma.eventAgent.findUnique({ where: { token } });
    if (!agent) return { error: "Lien invalide ou expiré" };

    if (agent.userId !== dbUser.id) {
        return { error: "Ce lien ne vous appartient pas" };
    }

    if (agent.status === "CONFIRMED") return { alreadyConfirmed: true };
    if (agent.status === "REVOKED") return { error: "Cette invitation a été révoquée" };

    await prisma.eventAgent.update({
        where: { token },
        data: { status: "CONFIRMED" },
    });

    revalidatePath(`/agent/${agent.eventId}/scan`);
    return { success: true, eventId: agent.eventId };
}

// ─────────────────────────────────────────────
// revokeAgent
// ─────────────────────────────────────────────

export async function revokeAgent(eventId: string, targetUserId: string) {
    const caller = await getCurrentUser();
    if (!caller) return { error: "Non authentifié" };

    if (caller.role !== "ORGANIZER" && caller.role !== "ADMIN") {
        return { error: "Accès refusé" };
    }

    const event = await prisma.event.findUnique({ where: { id: eventId } });
    if (!event) return { error: "Évènement introuvable" };

    if (caller.role !== "ADMIN" && event.organizerId !== caller.id) {
        return { error: "Accès refusé" };
    }

    await prisma.eventAgent.update({
        where: { eventId_userId: { eventId, userId: targetUserId } },
        data: { status: "REVOKED" },
    });

    revalidatePath(`/dashboard/events/${eventId}`);
    return { success: true };
}

// ─────────────────────────────────────────────
// setAgentRoles
// ─────────────────────────────────────────────

/** Rôles d'un membre de l'équipe : contrôle d'entrée et/ou point de vente. */
export async function setAgentRoles(eventId: string, targetUserId: string, roles: AgentRoles) {
    const caller = await getCurrentUser();
    if (!caller) return { error: "Non authentifié" };

    if (!roles.canScan && !roles.canSell) {
        return { error: "Gardez au moins un rôle, ou révoquez l'agent." };
    }

    const event = await prisma.event.findUnique({
        where: { id: eventId },
        select: { organizerId: true },
    });
    if (!event) return { error: "Évènement introuvable" };
    if (caller.role !== "ADMIN" && event.organizerId !== caller.id) {
        return { error: "Accès refusé" };
    }

    await prisma.eventAgent.update({
        where: { eventId_userId: { eventId, userId: targetUserId } },
        data: { canScan: roles.canScan, canSell: roles.canSell },
    });

    revalidatePath(`/dashboard/events/${eventId}`);
    return { success: true };
}
