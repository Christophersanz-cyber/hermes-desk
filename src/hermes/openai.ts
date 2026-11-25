import { modelIdsFromCatalog } from "../shared/brain";
import { modelAllowed } from "../shared/models";

export async function listOpenAIModels(key: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const response = await fetchImpl("https://api.openai.com/v1/models", {
    method: "GET",
    headers: { authorization: `Bearer ${key}` },
  });
  if (!response.ok) return [];
  const ids = modelIdsFromCatalog(await response.json()).filter(modelAllowed);
  const chat = ids.filter((id) => /^(gpt|chatgpt|o[134])/i.test(id));
  return (chat.length ? chat : ids).slice(0, 24);
}
