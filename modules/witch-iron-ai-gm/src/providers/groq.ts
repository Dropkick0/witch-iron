import type { AiGmProvider, AiGmRequest, AiGmResponse } from "@witch-iron/contracts";

export interface GroqProviderOptions {
  getApiKey: () => string | undefined;
  endpoint?: string;
}

interface GroqResponse {
  model?: string;
  choices?: Array<{ message?: { content?: string } }>;
}

export class GroqProvider implements AiGmProvider {
  readonly id = "groq";
  readonly #getApiKey: () => string | undefined;
  readonly #endpoint: string;

  constructor(options: GroqProviderOptions) {
    this.#getApiKey = options.getApiKey;
    this.#endpoint = options.endpoint ?? "https://api.groq.com/openai/v1/chat/completions";
  }

  async generate(request: AiGmRequest): Promise<AiGmResponse> {
    const apiKey = this.#getApiKey();
    if (!apiKey) throw new Error("A session Groq API key or configured relay is required.");

    const response = await fetch(this.#endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      throw new Error(`Groq request failed with HTTP ${response.status}.`);
    }

    const payload = (await response.json()) as GroqResponse;
    const text = payload.choices?.[0]?.message?.content;
    if (!text) throw new Error("Groq returned no assistant message.");

    return { text, model: payload.model ?? request.model, provider: this.id };
  }
}
