-- Raison de l'échec ou de l'expiration d'une commande (message du prestataire de paiement).
ALTER TABLE "Order" ADD COLUMN "failureReason" TEXT;
