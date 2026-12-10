import { env, pipeline } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
const wasm = env.backends.onnx.wasm!;
wasm.wasmPaths = new URL('/local-ai-runtime/', self.location.href).href;
wasm.numThreads = 1;
wasm.proxy = false;

const model = 'onnx-community/SmolLM2-135M-Instruct-ONNX';
const revision = 'b8a5c0f183b78c55955a5364f610c36668b5e681';

self.addEventListener('message', async (event: MessageEvent<string>) => {
  try {
    self.postMessage({ status: 'Loading the on-device model…' });
    let lastProgress = -1;
    const generate = await pipeline('text-generation', model, {
      device: 'wasm',
      dtype: 'q4',
      revision,
      progress_callback(progress) {
        if (progress.status !== 'progress' || !progress.file.endsWith('.onnx')) return;
        const percentage = Math.floor(progress.progress / 5) * 5;
        if (percentage !== lastProgress) {
          lastProgress = percentage;
          self.postMessage({ status: 'Preparing the model · ' + percentage + '%' });
        }
      },
    });
    self.postMessage({ status: 'Drafting on this device…' });
    try {
      const result = await generate([
        { role: 'system', content: 'You write short, factual product descriptions for a shop.' },
        { role: 'user', content: 'Write a catalogue description in one or two sentences using only these facts. Do not add specifications or claims.\n\n' + event.data },
      ], { max_new_tokens: 60, do_sample: false });
      const output = Array.isArray(result) ? result[0] : result;
      const messages = 'generated_text' in output ? output.generated_text : undefined;
      const lastMessage = Array.isArray(messages) ? messages.at(-1) : undefined;
      const draft = lastMessage?.role === 'assistant' ? lastMessage.content.trim() : '';
      if (!draft) throw new Error('The model returned an empty draft.');
      const complete = /^.*[.!?](?=\s|$)/s.exec(draft)?.[0];
      self.postMessage({ draft: complete || draft });
    } finally {
      await generate.dispose();
    }
  } catch {
    self.postMessage({ error: 'Could not generate a draft. Check your internet connection for the first download, then try again.' });
  }
}, { once: true });
