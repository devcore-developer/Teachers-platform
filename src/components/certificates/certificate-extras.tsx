"use client";

import QRCode from "react-qr-code";

/* ------------------------------------------------------------------ */
/* Client-side companions of the Manara certificate sheet.              */
/*   • CertificateQr      — the verification QR in the footer           */
/*   • CertificatePrintBar — the (never-printed) toolbar under the sheet*/
/* ------------------------------------------------------------------ */

/** The verification QR printed at the footer of the Manara sheet. */
export function CertificateQr({
  value,
  size = 92,
}: {
  value: string;
  size?: number;
}) {
  return (
    <div className="mc-qr-box">
      <QRCode value={value} size={size} bgColor="#FFFFFF" fgColor="#111827" />
    </div>
  );
}

/** Toolbar under the sheet — hidden when printing. */
export function CertificatePrintBar({
  certificateNumber,
}: {
  certificateNumber: string;
}) {
  return (
    <div
      className="mc-no-print"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 14,
        marginTop: 16,
        color: "#64748B",
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "inherit",
      }}
    >
      <span>رقم الشهادة: {certificateNumber}</span>
      <button
        type="button"
        onClick={() => window.print()}
        style={{
          background: "#2E6BD8",
          color: "#FFFFFF",
          border: "none",
          borderRadius: 999,
          padding: "8px 24px",
          fontWeight: 800,
          fontSize: 13,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        طباعة الشهادة
      </button>
    </div>
  );
}