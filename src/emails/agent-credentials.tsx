import {
    Body,
    Container,
    Head,
    Heading,
    Hr,
    Html,
    Preview,
    Section,
    Text,
    Button,
} from "@react-email/components";
import {
    badge,
    body,
    bodyText,
    container,
    ctaButtonPrimary,
    divider,
    footer,
    footerCopyright,
    footerLink,
    footerText,
    h1,
    h2,
    header,
    heroSection,
    logo,
    logoSub,
    section,
    subtitle,
    COLORS,
} from "./_theme";
import type { CSSProperties } from "react";

export interface AgentCredentialsEmailProps {
    recipientName: string;
    email: string;
    temporaryPassword: string;
    eventTitle: string;
    eventDate: string;
    organizerName: string;
    canScan: boolean;
    canSell: boolean;
    appUrl: string;
}

/**
 * Compte créé pour un membre de l'équipe d'un événement (vendeur et/ou
 * contrôle d'entrée) qui n'avait pas encore de compte : identifiants +
 * accès déjà actif, sans étape d'acceptation.
 */
export function AgentCredentialsEmail({
    recipientName,
    email,
    temporaryPassword,
    eventTitle,
    eventDate,
    organizerName,
    canScan,
    canSell,
    appUrl,
}: AgentCredentialsEmailProps) {
    const roles = [canSell && "Point de vente", canScan && "Contrôle d'entrée"].filter(Boolean).join(" et ");
    const mode = canSell && !canScan ? "Vente" : canScan && !canSell ? "Entrée" : "Vente ou Entrée";

    return (
        <Html lang="fr">
            <Head />
            <Preview>{`Vos accès Benin Events pour ${eventTitle}`}</Preview>
            <Body style={body}>
                <Section style={header}>
                    <Container style={{ textAlign: "center" }}>
                        <Text style={logo}>BE</Text>
                        <Text style={logoSub}>Benin Events</Text>
                    </Container>
                </Section>

                <Container style={container}>
                    <Section style={heroSection}>
                        <Text style={badge("success")}>✓ Accès activé</Text>
                        <Heading style={h1}>Vos accès Benin Events</Heading>
                        <Text style={subtitle}>
                            Bonjour {recipientName}, {organizerName} vous a ajouté à
                            l&apos;équipe de <strong>{eventTitle}</strong> ({eventDate}),
                            en tant que <strong>{roles}</strong>. Votre compte est
                            prêt et votre accès est déjà actif.
                        </Text>
                    </Section>

                    <Hr style={divider} />

                    <Section style={section}>
                        <Heading style={h2}>Vos identifiants</Heading>
                        <Section style={credBox}>
                            <Text style={credLine}>
                                <strong>Email :</strong> {email}
                            </Text>
                            <Text style={{ ...credLine, marginBottom: 0 }}>
                                <strong>Mot de passe :</strong>{" "}
                                <span style={passwordStyle}>{temporaryPassword}</span>
                            </Text>
                        </Section>

                        <Section style={{ textAlign: "center", marginTop: "24px" }}>
                            <Button href={`${appUrl}/sign-in?redirect_url=%2Fdashboard%2Fscan`} style={ctaButtonPrimary}>
                                Me connecter →
                            </Button>
                        </Section>
                    </Section>

                    <Hr style={divider} />

                    <Section style={section}>
                        <Heading style={h2}>Comment scanner</Heading>
                        <Text style={bodyText}>
                            1. Connectez-vous sur beninevents.com depuis votre téléphone.
                            <br />
                            2. Ouvrez votre tableau de bord, rubrique <strong>Contrôle d&apos;accès</strong>.
                            <br />
                            3. Appuyez sur <strong>{eventTitle}</strong>.
                            <br />
                            4. Choisissez le mode <strong>{mode}</strong>, puis scannez le QR code du billet.
                        </Text>
                        {canSell && (
                            <Text style={bodyText}>
                                Scannez toujours un billet <strong>avant</strong> de le remettre :
                                un billet non scanné est refusé à l&apos;entrée.
                            </Text>
                        )}
                        <Text style={{ ...bodyText, color: COLORS.mutedForeground }}>
                            Pour choisir votre propre mot de passe, utilisez{" "}
                            <a href={`${appUrl}/forgot-password`} style={footerLink}>
                                Mot de passe oublié
                            </a>{" "}
                            avec votre email.
                        </Text>
                    </Section>

                    <Section style={footer}>
                        <Text style={footerText}>
                            Une question ?{" "}
                            <a href={`${appUrl}/contact`} style={footerLink}>
                                Contactez-nous
                            </a>
                        </Text>
                        <Text style={footerCopyright}>
                            © {new Date().getFullYear()} Benin Events. Tous droits réservés.
                        </Text>
                    </Section>
                </Container>
            </Body>
        </Html>
    );
}

const credBox: CSSProperties = {
    backgroundColor: COLORS.muted,
    borderRadius: "12px",
    padding: "20px 24px",
    border: `1px solid ${COLORS.border}`,
};

const credLine: CSSProperties = {
    color: COLORS.foreground,
    fontSize: "14px",
    margin: "0 0 10px",
};

const passwordStyle: CSSProperties = {
    fontFamily: "monospace",
    fontSize: "15px",
    fontWeight: 700,
    color: COLORS.primary,
};
