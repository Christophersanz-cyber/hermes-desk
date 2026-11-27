import { useState } from "react";
import type { DeskMessage } from "../../shared/types";

export function QuestionCard({ slug, message, onPick }: { slug: string; message: DeskMessage; onPick?: (option: string) => void }) {
  const question = message.question;
  const clarify = message.clarify;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sent, setSent] = useState("");
  if (clarify && (clarify.state === "answered" || sent)) {
    const prompt = question?.prompt || message.text;
    return (
      <div className="question-card" role="group" aria-label={prompt}>
        <p>{prompt}</p>
        <p>{sent || clarify.answer}</p>
      </div>
    );
  }
  if (clarify?.state === "pending") {
    const questions = clarify.questions.length
      ? clarify.questions
      : [{ qid: "q0", question: question?.prompt || message.text, choices: [] }];
    return (
      <form
        className="question-card"
        aria-label={questions[0]?.question || "Question"}
        onSubmit={(event) => {
          event.preventDefault();
          const answers: Record<string, string> = {};
          for (const item of questions) {
            const text = (drafts[item.qid] || "").trim();
            if (text) answers[item.qid] = text;
          }
          if (!Object.keys(answers).length) return;
          setSent(Object.values(answers).join("\n"));
          void window.hermesDesk.answerClarify(message.id, answers);
        }}
      >
        {questions.map((item) => (
          <label key={item.qid} className="field">
            <span>{item.question}</span>
            {item.choices.length > 0 && (
              <div className="row-actions">
                {item.choices.map((choice) => (
                  <button
                    key={choice}
                    className={drafts[item.qid] === choice ? "text-btn primary" : "text-btn"}
                    type="button"
                    onClick={() => setDrafts((current) => ({ ...current, [item.qid]: choice }))}
                  >{choice}</button>
                ))}
              </div>
            )}
            <input
              aria-label={`Answer: ${item.question}`}
              value={drafts[item.qid] ?? ""}
              onChange={(event) => setDrafts((current) => ({ ...current, [item.qid]: event.target.value }))}
            />
          </label>
        ))}
        <button className="text-btn primary" type="submit">Send answer</button>
      </form>
    );
  }
  if (!question?.options.length) return null;
  return (
    <div className="question-card" role="group" aria-label={question.prompt}>
      <p>{question.prompt}</p>
      <div className="row-actions">
        {question.options.map((option) => (
          <button
            key={option}
            className={question.picked === option ? "text-btn primary" : "text-btn"}
            type="button"
            disabled={Boolean(question.picked)}
            onClick={() => {
              void window.hermesDesk.pickQuestion(slug, message.id, option).then(() => onPick?.(option));
            }}
          >{option}</button>
        ))}
      </div>
    </div>
  );
}
