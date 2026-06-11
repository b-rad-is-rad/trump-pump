import Anthropic from "@anthropic-ai/sdk";

let anthropic: Anthropic | null = null;

export function initAnthropic(): Anthropic {
  if (anthropic) return anthropic;
  anthropic = new Anthropic();
  return anthropic;
}
