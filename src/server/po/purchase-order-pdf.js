import "server-only";
import path from "node:path";
import { Document, Font, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatCount, formatDate, formatDateTime, formatMoney } from "@/lib/format";

// The purchase order as a PDF (A4), drawn with @react-pdf/renderer: React
// components (View, Text) laid out with flexbox, rendered to a file on the server.
// Fonts: IBM Plex from @fontsource (the same family as the app, OFL licence).
// The colors repeat the app's tokens (globals.css): a PDF cannot read CSS variables.

const fontFile = (pkg, weight) =>
  path.join(process.cwd(), "node_modules", "@fontsource", pkg, "files", `${pkg}-latin-${weight}-normal.woff`);

Font.register({
  family: "Plex Sans",
  fonts: [400, 500, 600].map((fontWeight) => ({ src: fontFile("ibm-plex-sans", fontWeight), fontWeight })),
});
Font.register({
  family: "Plex Mono",
  fonts: [400, 500].map((fontWeight) => ({ src: fontFile("ibm-plex-mono", fontWeight), fontWeight })),
});
// Never cut words with a hyphen (numbers like DA-2026-0054 must stay whole).
Font.registerHyphenationCallback((word) => [word]);

const C = {
  ink: "#1b2430",
  muted: "#5e6672",
  line: "#e1ddd3",
  brand: "#0f5f73",
  brandSoft: "#e1eff2",
  canvas: "#f5f3ee",
  warning: "#7a4e00",
  warningSoft: "#fbefd5",
};

const s = StyleSheet.create({
  page: { fontFamily: "Plex Sans", fontSize: 9.5, color: C.ink, paddingTop: 40, paddingBottom: 56, paddingHorizontal: 44 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  logo: { width: 26, height: 26, borderRadius: 4, backgroundColor: C.brand, color: "#ffffff", fontSize: 15, fontWeight: 600, textAlign: "center", paddingTop: 3 },
  org: { fontSize: 14, fontWeight: 600 },
  small: { fontSize: 8, color: C.muted },
  title: { fontSize: 18, fontWeight: 600, color: C.brand, textAlign: "right", marginBottom: 4 },
  // lineHeight is set per text block: on the Page it hides the absolute footer (react-pdf 4.9).
  para: { lineHeight: 1.45 },
  mono: { fontFamily: "Plex Mono" },
  demo: { marginTop: 16, padding: 8, borderRadius: 4, backgroundColor: C.warningSoft, color: C.warning, fontSize: 8.5, lineHeight: 1.45 },
  meta: { flexDirection: "row", marginTop: 18, borderWidth: 1, borderColor: C.line, borderRadius: 4 },
  metaCell: { flex: 1, padding: 10, borderRightWidth: 1, borderRightColor: C.line },
  metaLast: { flex: 1, padding: 10 },
  label: { fontSize: 7.5, color: C.muted, textTransform: "uppercase", marginBottom: 2 },
  strong: { fontWeight: 500 },
  section: { marginTop: 20 },
  h2: { fontSize: 11, fontWeight: 600, marginBottom: 6 },
  tr: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 6 },
  th: { flexDirection: "row", backgroundColor: C.canvas, paddingVertical: 5, fontSize: 7.5, color: C.muted, textTransform: "uppercase" },
  cNum: { width: 22, paddingLeft: 6 },
  cDesc: { flex: 1, paddingRight: 8 },
  cQty: { width: 50, textAlign: "right" },
  cUnit: { width: 90, textAlign: "right" },
  cTotal: { width: 96, textAlign: "right", paddingRight: 6 },
  totalRow: { flexDirection: "row", justifyContent: "flex-end", paddingVertical: 8, gap: 16 },
  totalBox: { flexDirection: "row", gap: 16, backgroundColor: C.brandSoft, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 4 },
  signs: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  sign: { width: "31.5%", borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 8, minHeight: 64 },
  footer: { position: "absolute", bottom: 24, left: 44, right: 44, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: C.muted, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 6 },
});

/**
 * @param {object} props
 * @param {object} props.request   getRequestDetail() result with a PO number
 * @param {object} props.labels    DICTIONARIES[locale].purchaseOrder
 * @param {object} props.stepNames DICTIONARIES[locale].requestDetail.steps
 * @param {string} props.locale
 */
export function PurchaseOrderPdf({ request, labels, stepNames, locale }) {
  const money = (minor) => formatMoney(minor, locale);
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
  // Signatures: the approvals of the round that led to this order, then the issuer.
  const approvals = request.steps.filter((step) => step.round === request.round && step.status === "APPROVED");

  return (
    <Document title={`${labels.title} ${request.poNumber}`} author="Orya Services (fictional)" creator="Bonacord" producer="Bonacord" language={locale}>
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <View>
            <View style={s.brandRow}>
              <Text style={s.logo}>O</Text>
              <Text style={s.org}>Orya Services</Text>
            </View>
            <Text style={[s.small, { marginTop: 6 }]}>{labels.orgNote}</Text>
          </View>
          <View>
            <Text style={s.title}>{labels.title}</Text>
            <Text style={[s.mono, { fontSize: 12, textAlign: "right", marginTop: 2 }]}>{request.poNumber}</Text>
            <Text style={[s.small, { textAlign: "right", marginTop: 2 }]}>
              {fill(labels.issuedOn, { date: formatDate(request.poIssuedAt, locale) })}
            </Text>
          </View>
        </View>

        <Text style={s.demo}>{labels.demoNotice}</Text>

        <View style={s.meta}>
          <View style={s.metaCell}>
            <Text style={s.label}>{labels.request}</Text>
            <Text style={[s.mono, s.strong]}>{request.number}</Text>
            <Text>{request.title}</Text>
          </View>
          <View style={s.metaCell}>
            <Text style={s.label}>{labels.requestedBy}</Text>
            <Text style={s.strong}>{request.requesterName}</Text>
            <Text>{request.departmentName}</Text>
          </View>
          <View style={s.metaLast}>
            <Text style={s.label}>{labels.neededBy}</Text>
            <Text style={s.strong}>{request.neededBy ? formatDate(request.neededBy, locale) : labels.notSet}</Text>
            <Text style={s.small}>{fill(labels.fiscalYear, { year: request.fiscalYear })}</Text>
          </View>
        </View>

        <View style={s.section}>
          <Text style={s.h2}>{labels.items}</Text>
          <View style={s.th} fixed>
            <Text style={s.cNum}>#</Text>
            <Text style={s.cDesc}>{labels.description}</Text>
            <Text style={s.cQty}>{labels.quantity}</Text>
            <Text style={s.cUnit}>{labels.unitPrice}</Text>
            <Text style={s.cTotal}>{labels.lineTotal}</Text>
          </View>
          {request.items.map((item) => (
            <View key={item.position} style={s.tr} wrap={false}>
              <Text style={[s.cNum, s.small]}>{item.position}</Text>
              <Text style={s.cDesc}>{item.description}</Text>
              <Text style={[s.cQty, s.mono]}>{formatCount(item.quantity, locale)}</Text>
              <Text style={[s.cUnit, s.mono]}>{money(item.unitPriceMinor)}</Text>
              <Text style={[s.cTotal, s.mono]}>{money(item.lineTotalMinor)}</Text>
            </View>
          ))}
          <View style={s.totalRow}>
            <View style={s.totalBox}>
              <Text style={s.strong}>{labels.total}</Text>
              <Text style={[s.mono, s.strong]}>{money(request.totalMinor)} MAD</Text>
            </View>
          </View>
        </View>

        {request.justification ? (
          <View style={s.section} wrap={false}>
            <Text style={s.h2}>{labels.justification}</Text>
            <Text style={s.para}>{request.justification}</Text>
          </View>
        ) : null}

        <View style={s.section} wrap={false}>
          <Text style={s.h2}>{labels.approvals}</Text>
          <View style={s.signs}>
            {approvals.map((step) => (
              <View key={`${step.round}-${step.position}`} style={s.sign}>
                <Text style={s.label}>{stepNames[step.kind]}</Text>
                <Text style={s.strong}>{step.decidedByName}</Text>
                <Text style={s.small}>{fill(labels.approvedOn, { date: formatDateTime(step.decidedAt, locale) })}</Text>
              </View>
            ))}
            <View style={s.sign}>
              <Text style={s.label}>{labels.issuedBy}</Text>
              <Text style={s.strong}>{request.poIssuedByName}</Text>
              <Text style={s.small}>{fill(labels.issuedAt, { date: formatDateTime(request.poIssuedAt, locale) })}</Text>
            </View>
          </View>
          <Text style={[s.small, { marginTop: 8 }]}>{labels.electronic}</Text>
        </View>

        <View style={s.footer} fixed>
          <Text style={s.mono}>{`${request.poNumber} · ${request.number}`}</Text>
          <Text>{labels.footer}</Text>
          <Text render={({ pageNumber, totalPages }) => fill(labels.page, { page: pageNumber, pages: totalPages })} />
        </View>
      </Page>
    </Document>
  );
}