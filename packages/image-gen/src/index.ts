export interface ImageGenRequest {
  prompt: string;
  promptFile: string;
  width: number;
  height: number;
  referenceFiles: string[];
}

export interface ImageGenResult {
  enabled: boolean;
  skippedReason: string | null;
  outputFile: string;
  model: string;
}

export interface ImageGenAdapter {
  enabled: boolean;
  generate(request: ImageGenRequest): Promise<ImageGenResult>;
}

export function createImageGenAdapter(env: NodeJS.Dict<string> = process.env): ImageGenAdapter {
  const enabled = env.IMAGE_GENERATION_ENABLED === 'true' && Boolean(env.OPENAI_API_KEY || env.XAI_API_KEY);
  const model = env.OPENAI_IMAGE_MODEL ?? env.XAI_IMAGE_MODEL ?? 'disabled';
  return {
    enabled,
    async generate(request) {
      if (!enabled) {
        return {
          enabled: false,
          skippedReason: 'IMAGE_GENERATION_ENABLED is false or no API key is configured',
          outputFile: request.promptFile.replace(/prompts\//, 'generated/').replace(/\.md$/, '.png'),
          model,
        };
      }
      throw new Error('Live image generation must be invoked by the host design workflow, not the web runtime');
    },
  };
}
