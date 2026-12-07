// Browser-safe: client components import this file, so it must not import Prisma's runtime or any Node module.
export const KYC_DOC_TYPES = ["PASSPORT", "ID_CARD", "DRIVING_LICENCE"] as const;
export type KycDocTypeValue = (typeof KYC_DOC_TYPES)[number];

export const KYC_SIDES = ["FRONT", "BACK", "SELFIE"] as const;
export type KycSideValue = (typeof KYC_SIDES)[number];

export const KYC_DOC_LABEL: Record<KycDocTypeValue, string> = {
  PASSPORT: "Passport",
  ID_CARD: "ID card",
  DRIVING_LICENCE: "Driving licence",
};

export const KYC_SIDE_LABEL: Record<KycSideValue, string> = {
  FRONT: "Front of document",
  BACK: "Back of document",
  SELFIE: "Selfie holding the document",
};

export const KYC_STATUS_LABEL = { PENDING: "Under review", APPROVED: "Approved", REJECTED: "Rejected" } as const;

export const isKycDocType = (value: string): value is KycDocTypeValue => (KYC_DOC_TYPES as readonly string[]).includes(value);
export const isKycSide = (value: string): value is KycSideValue => (KYC_SIDES as readonly string[]).includes(value);

/** The sides a document type needs. A passport has one photo page, so no back. */
export function requiredSides(docType: KycDocTypeValue): KycSideValue[] {
  return docType === "PASSPORT" ? ["FRONT", "SELFIE"] : ["FRONT", "BACK", "SELFIE"];
}
