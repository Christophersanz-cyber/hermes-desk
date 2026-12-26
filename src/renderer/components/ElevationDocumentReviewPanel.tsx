import type { ElevationDocumentReview, ElevationImportFileResult } from "../../shared/elevation";

export function ElevationDocumentReviewPanel({
  reviews,
  financialResults = [],
  onOpenDocument,
  onOpenWorkbook,
}: {
  reviews: ElevationDocumentReview[];
  financialResults?: ElevationImportFileResult[];
  onOpenDocument?: (review: ElevationDocumentReview) => void;
  onOpenWorkbook?: () => void;
}) {
  if (!reviews.length && !financialResults.length) return null;
  return (
    <section className="elevation-document-reviews" aria-label="Halo document reviews">
      <h3>Halo document reviews</h3>
      <p className="meta">Halo identified each imported file and prepared the work for you to review. Non-financial figures stay out of the financial workbook.</p>
      {financialResults.map((result) => (
        <article key={`${result.kind}-${result.sourceName}`} className="elevation-document-review">
          <h4>{result.sourceName}</h4>
          {result.kind === "needs-review" ? (
            <p className="elevation-error" role="alert">Needs review · Halo could not map figures from this document. Open the workbook and map the rows.</p>
          ) : (
            <p>Financial statement · Halo spread {result.appliedCount ?? 0} cell(s){result.brain ? ` · brain ${result.brain}` : ""}.</p>
          )}
          {result.periods?.length ? <p className="meta">Periods: {result.periods.join(", ")}</p> : null}
          {onOpenWorkbook ? (
            <button className="text-btn" type="button" onClick={onOpenWorkbook}>Open financial workbook</button>
          ) : null}
        </article>
      ))}
      {reviews.map((review) => (
        <article key={review.id} className="elevation-document-review" id={`document-review-${review.id}`}>
          <h4>{review.documentName}</h4>
          <p className="meta">{review.documentType}{review.folder ? ` · filed in ${review.folder}` : ""}{review.brain ? ` · brain ${review.brain}` : ""}</p>
          <p>{review.summary}</p>
          {review.facts.length > 0 ? (
            <>
              <h5>Key facts</h5>
              <dl className="elevation-document-facts">
                {review.facts.map((fact) => (
                  <div key={`${review.id}-${fact.label}`}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
          {review.issues.length > 0 ? (
            <>
              <h5>Issues to review</h5>
              <ul>
                {review.issues.map((issue, index) => (
                  <li key={`${review.id}-issue-${index}`}>{issue.label}{issue.detail ? ` · ${issue.detail}` : ""}</li>
                ))}
              </ul>
            </>
          ) : null}
          {onOpenDocument ? (
            <button className="text-btn" type="button" onClick={() => onOpenDocument(review)}>
              Open filed document · {review.documentName}
            </button>
          ) : null}
        </article>
      ))}
    </section>
  );
}
