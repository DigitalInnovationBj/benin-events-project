import crypto from "crypto";
import type { CardFeeConfig } from "@/lib/card-fee";

/**
 * Client GeniusPay — paiement par carte bancaire (Visa, Mastercard) des
 * billets. Le Mobile Money reste sur FeexPay (lib/feexpay.ts).
 *
 * Variables d'environnement (déjà configurées lors de l'ancienne
 * intégration) : GENIUSPAY_API_KEY, GENIUSPAY_API_SECRET,
 * GENIUSPAY_WEBHOOK_SECRET ; optionnelles : GENIUSPAY_BASE_URL,
 * GENIUSPAY_FEE_PERCENT (3 % par défaut) et GENIUSPAY_FEE_FIXED (100 FCFA par
 * défaut) — la grille de frais GeniusPay répercutée sur l'acheteur.
 */

// HTTPS obligatoire : les clés API circulent dans les en-têtes.
const BASE_URL =
    process.env.GENIUSPAY_BASE_URL?.replace(/\/$/, "") ??
    "https://geniuspay.ci/api/v1/merchant";

/** Grille des frais de carte GeniusPay (pourcentage + fixe par transaction). */
export function geniusPayFeeConfig(): CardFeeConfig {
    const percent = Number(process.env.GENIUSPAY_FEE_PERCENT);
    const fixed = Number(process.env.GENIUSPAY_FEE_FIXED);
    return {
        percent: process.env.GENIUSPAY_FEE_PERCENT && Number.isFinite(percent) && percent >= 0 && percent < 50 ? percent : 3,
        fixed: process.env.GENIUSPAY_FEE_FIXED && Number.isFinite(fixed) && fixed >= 0 ? fixed : 100,
    };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const key = process.env.GENIUSPAY_API_KEY;
    const secret = process.env.GENIUSPAY_API_SECRET;
    if (!key || !secret) throw new Error("GeniusPay n'est pas configuré.");

    const res = await fetch(`${BASE_URL}${path}`, {
        ...init,
        headers: {
            "X-API-Key": key,
            "X-API-Secret": secret,
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(init?.headers ?? {}),
        },
        cache: "no-store",
    });

    const body = await res.json().catch(() => null);
    if (!res.ok || body?.success === false) {
        console.error(`[GeniusPay] ${init?.method ?? "GET"} ${path} → ${res.status}`, body);
        throw new Error(body?.error?.message ?? body?.message ?? `GeniusPay ${res.status}`);
    }
    return body as T;
}

type PaymentData = {
    reference: string;
    external_reference?: string | null;
    amount: number;
    status: "pending" | "processing" | "completed" | "failed" | "cancelled" | "refunded" | string;
    checkout_url?: string | null;
    payment_url?: string | null;
    // Champs de diagnostic éventuels selon l'issue du paiement.
    failure_reason?: string | null;
    failure_message?: string | null;
    message?: string | null;
};

/**
 * Crée un paiement par carte et renvoie l'URL de la page de paiement.
 * `externalReference` (référence de commande) sert aussi de clé
 * d'idempotence : un nouvel essai ne crée pas de second paiement.
 */
export async function createCardPayment(input: {
    amount: number;
    description: string;
    externalReference: string;
    customer: { name?: string; email?: string };
    successUrl: string;
    errorUrl: string;
    metadata?: Record<string, string>;
}): Promise<{ reference: string; redirectUrl: string }> {
    const res = await request<{ data: PaymentData }>("/payments", {
        method: "POST",
        headers: { "Idempotency-Key": input.externalReference },
        body: JSON.stringify({
            amount: input.amount,
            currency: "XOF",
            payment_method: "card",
            description: input.description.slice(0, 500),
            external_reference: input.externalReference,
            customer: input.customer,
            success_url: input.successUrl,
            error_url: input.errorUrl,
            metadata: input.metadata,
        }),
    });

    const redirectUrl = res.data.payment_url || res.data.checkout_url;
    if (!res.data.reference || !redirectUrl) {
        throw new Error("Réponse GeniusPay incomplète.");
    }
    return { reference: res.data.reference, redirectUrl };
}

/** Statut normalisé, aligné sur celui de FeexPay pour la réconciliation. */
export type CardPaymentStatus = "SUCCESSFUL" | "FAILED" | "PENDING";

/** Revérification côté serveur — jamais faire confiance au contenu du webhook. */
export async function getCardPayment(
    reference: string,
): Promise<{ status: CardPaymentStatus; amount: number; reason: string | null }> {
    const res = await request<{ data: PaymentData }>(
        `/payments/${encodeURIComponent(reference)}`,
    );
    const s = res.data.status;
    const status: CardPaymentStatus =
        s === "completed" ? "SUCCESSFUL" : s === "failed" || s === "cancelled" ? "FAILED" : "PENDING";
    const detail = res.data.failure_reason ?? res.data.failure_message ?? res.data.message ?? null;
    const reason =
        status !== "FAILED"
            ? null
            : s === "cancelled"
              ? `Paiement par carte annulé${detail ? ` : ${detail}` : " par le client"}`
              : `Paiement par carte refusé${detail ? ` : ${detail}` : ""}`;
    return { status, amount: Number(res.data.amount), reason };
}

/**
 * Signature des webhooks : HMAC-SHA256 de `timestamp + "." + corps brut`
 * avec le secret du webhook, comparée en temps constant.
 */
export function verifyWebhookSignature(
    rawBody: string,
    timestamp: string | null,
    signature: string | null,
): boolean {
    const secret = process.env.GENIUSPAY_WEBHOOK_SECRET;
    if (!secret || !timestamp || !signature) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(`${timestamp}.${rawBody}`)
        .digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature.trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}
