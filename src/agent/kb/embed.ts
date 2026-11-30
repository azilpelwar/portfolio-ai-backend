/**
 * Titan Text Embeddings v2 (1,024 dims). Tests inject a fake via setEmbedderForTests.
 * NODE_ENV=test never calls Bedrock.
 */
import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';

export const EMBEDDING_MODEL_ID = 'amazon.titan-embed-text-v2:0';
export const EMBEDDING_DIMS = 1024;

export type Embedder = (text: string) => Promise<number[]>;

let override: Embedder | null = null;
let sdk: BedrockRuntimeClient | null = null;

export function setEmbedderForTests(embedder: Embedder | null): void {
  override = embedder;
}

export function vectorLiteral(values: number[]): string {
  if (values.length !== EMBEDDING_DIMS) {
    throw new Error(`Expected ${EMBEDDING_DIMS} embedding dimensions`);
  }
  return `[${values.join(',')}]`;
}

/** Stable unit-ish vector. Coffee-like text shares dimension 0 so search can rank it. */
export function deterministicEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMS).fill(0);
  if (/starbucks|tim hortons|coffee/i.test(text)) {
    vec[0] = 1;
    vec[1] = /tim hortons/i.test(text) ? 0.15 : /starbucks/i.test(text) ? 0.25 : 0;
    return vec;
  }
  let hash = 0;
  for (const ch of text) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
  vec[2 + (hash % (EMBEDDING_DIMS - 2))] = 1;
  return vec;
}

async function titanEmbed(text: string): Promise<number[]> {
  if (!sdk) {
    sdk = new BedrockRuntimeClient({
      region: process.env.REGION || process.env.AWS_REGION || 'us-east-1',
    });
  }
  const response = await sdk.send(
    new InvokeModelCommand({
      modelId: EMBEDDING_MODEL_ID,
      contentType: 'application/json',
      accept: 'application/json',
      body: new TextEncoder().encode(
        JSON.stringify({
          inputText: text.slice(0, 8000),
          dimensions: EMBEDDING_DIMS,
          normalize: true,
        }),
      ),
    }),
  );
  const parsed = JSON.parse(new TextDecoder().decode(response.body)) as {
    embedding?: number[];
  };
  if (!parsed.embedding || parsed.embedding.length !== EMBEDDING_DIMS) {
    throw new Error('Embedding response was not 1024 dimensions');
  }
  return parsed.embedding;
}

export function getEmbedder(): Embedder {
  if (override) return override;
  if (process.env.NODE_ENV === 'test') {
    throw new Error('Embedder is not stubbed in tests');
  }
  return titanEmbed;
}
