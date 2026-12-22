import { useEffect, useState } from "react";
import { BUYER_FAQ_SECTIONS } from "../../elevation/buyer-faq";
import { LISTING_FIELDS, listingFieldCount, listingPastePack, type ListingDraft } from "../../elevation/listing";
import { packagePieceLabel } from "../../elevation/deal-package";
import type { ElevationBuyerFaq, ElevationDealPackage as DealPackageData, ElevationEngagementDetail } from "../../shared/elevation";

export function ElevationDealPackage({
  detail,
  onNotice,
  onOpenCim,
}: {
  detail: ElevationEngagementDetail;
  onNotice: (message: string) => void;
  onOpenCim: () => void;
}) {
  const api = window.hermesDesk.elevation;
  const [pack, setPack] = useState<DealPackageData | null>(null);
  const [error, setError] = useState("");
  const [listing, setListing] = useState<ListingDraft | null>(null);
  const [faq, setFaq] = useState<ElevationBuyerFaq | null>(null);

  const reload = () => {
    void api?.dealPackage(detail.id).then((result) => {
      if (!result.ok) {
        setPack(null);
        setError(result.message);
        return;
      }
      setError("");
      setPack(result.data);
      setListing(result.data.listing);
      setFaq(result.data.faq);
    });
  };

  useEffect(() => {
    reload();
    // Load once per deal; reload() is recreated each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.id]);

  if (error) {
    return (
      <div className="elevation-error" role="alert">
        <strong>Deal Package</strong>
        <p>{error}</p>
        <button className="text-btn primary" type="button" onClick={reload}>Retry</button>
      </div>
    );
  }
  if (!pack || !listing || !faq) return <p className="meta">Loading deal package…</p>;

  const paste = listingPastePack(listing);

  return (
    <div className="elevation-deal-package">
      <section className="elevation-panel">
        <h2>Deal Package</h2>
        <p className="meta">BizBuySell listing, CIM, and Buyer FAQ. Nothing is posted to BizBuySell. Missing facts stay blank or marked Needed.</p>
        <ul className="elevation-package-status">
          <li>BizBuySell listing · {packagePieceLabel(pack.listingStatus)}</li>
          <li>CIM · {packagePieceLabel(pack.cimStatus)}</li>
          <li>Buyer FAQ · {packagePieceLabel(pack.faqStatus)}</li>
        </ul>
      </section>
      <section className="elevation-panel">
        <h3>BizBuySell listing</h3>
        <p className="meta">Same fields and character limits as Elevate Web OS. Copy a field or the full paste pack. Nothing is posted.</p>
        {LISTING_FIELDS.map((field) => {
          const value = listing[field.key] ?? "";
          const count = listingFieldCount(value, field.max);
          return (
            <label key={field.key} className="elevation-field">
              {field.label} · {count.used}/{field.max}
              {field.max > 200
                ? <textarea aria-label={field.label} maxLength={field.max} rows={4} value={value} onChange={(event) => setListing({ ...listing, [field.key]: event.target.value.slice(0, field.max) })} />
                : <input aria-label={field.label} maxLength={field.max} value={value} onChange={(event) => setListing({ ...listing, [field.key]: event.target.value.slice(0, field.max) })} />}
              <button className="text-btn" type="button" onClick={() => void navigator.clipboard.writeText(value).then(() => onNotice(`Copied ${field.label}.`))}>Copy {field.label}</button>
            </label>
          );
        })}
        <div className="row-actions">
          <button className="text-btn primary" type="button" onClick={() => {
            void api?.saveListingDraft(detail.id, listing).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              onNotice("Listing draft saved.");
              reload();
            });
          }}>Save listing draft</button>
          <button className="text-btn" type="button" onClick={() => void navigator.clipboard.writeText(paste).then(() => onNotice("Copied the full listing paste pack."))}>Copy full paste pack</button>
        </div>
        <pre className="elevation-paste-pack">{paste}</pre>
      </section>
      <section className="elevation-panel">
        <h3>CIM</h3>
        <p>The CIM builder already lives on this deal. Open it to edit, generate, and export. Empty sections stay blank until you add facts.</p>
        <button className="text-btn primary" type="button" onClick={onOpenCim}>Open CIM builder</button>
      </section>
      <section className="elevation-panel">
        <h3>Buyer FAQ</h3>
        <p className="meta">{faq.businessName || detail.name}. Revenue {faq.revenue || "Needed"}. Gross SDE {faq.grossSde || "Needed"}. Net income {faq.netIncome || "Needed"}.</p>
        <div className="row-actions">
          <button className="text-btn" type="button" onClick={() => {
            void api?.generateBuyerFaq(detail.id).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              setFaq(result.data);
              onNotice("Buyer FAQ generated from known figures. Missing facts are marked Needed.");
            });
          }}>Generate FAQ</button>
          <button className="text-btn primary" type="button" onClick={() => {
            void api?.saveBuyerFaq(detail.id, faq.answers).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              setFaq(result.data);
              onNotice("Buyer FAQ saved.");
              reload();
            });
          }}>Save FAQ</button>
          <button className="text-btn" type="button" onClick={() => {
            void api?.exportBuyerFaq(detail.id).then((result) => {
              if (!result.ok) { onNotice(result.message); return; }
              onNotice(`Exported ${result.data.filePath}`);
            });
          }}>Export FAQ</button>
        </div>
        {BUYER_FAQ_SECTIONS.map((section) => (
          <div key={section.heading} className="elevation-faq-section">
            <h4>{section.heading}</h4>
            {section.questions.map((question) => (
              <label key={question} className="elevation-field">
                {question}
                <textarea
                  aria-label={question}
                  rows={2}
                  value={faq.answers[question] ?? ""}
                  placeholder="Needed"
                  onChange={(event) => setFaq({ ...faq, answers: { ...faq.answers, [question]: event.target.value } })}
                />
              </label>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
