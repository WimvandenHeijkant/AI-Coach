// The connection to Claude. The key lives in a file only this container can read: not in the
// database, not in the log, and never sent to the browser.
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

export const MODEL = 'claude-opus-5-5';
const DOLLARS = { input: 4 / 1e6, output: 20 / 1e6 };   // per token, for the estimate in the settings
export const dollars = (input, output) => input * DOLLARS.input + output * DOLLARS.output;

const KEY_FILE = join(process.env.SECRETS_DIR || '/data/secrets', 'claude-key');
const client = (apiKey) => new Anthropic({ apiKey, timeout: 180_000, maxRetries: 2 });
const readKey = () => readFile(KEY_FILE, 'utf8').then((k) => k.trim() || null, (e) => { if (e.code === 'ENOENT') return null; throw e; });
export const hasKey = async () => Boolean(await readKey());

const problem = (message, status = 502) => Object.assign(new Error(message), { status, explain: true });
// What went wrong, in words for the athlete.
export function explainError(e) {
  if (e.explain) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return problem('Claude does not accept the API key. Enter a new one in the settings.', 400);
  if (e instanceof Anthropic.RateLimitError) return problem('Claude is busy, or the limit of your account is reached. Try again later.', 429);
  if (e instanceof Anthropic.APIConnectionError) return problem('Claude cannot be reached.');
  if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message)) return problem('Your Claude account has no credit left. Add some in the Claude Console.', 400);
  if (e instanceof Anthropic.APIError) return problem(`Claude answered with an error (${e.status}).`);
  return e;
}

// Checks the key first. Asking about the model is free and sends no data.
export async function saveKey(key) {
  try { await client(key).models.retrieve(MODEL); } catch (e) { throw explainError(e); }
  await writeFile(`${KEY_FILE}.tmp`, key, { mode: 0o600 });
  await rename(`${KEY_FILE}.tmp`, KEY_FILE);
}
export const deleteKey = () => rm(KEY_FILE, { force: true });

const schemaOf = (input) => { const { $schema: _version, ...schema } = z.toJSONSchema(input, { io: 'input' }); return schema; };

// A conversation in which Claude can use tools. tools: [{ name, description, input (zod object), run(args) -> object }].
// Each round's answer goes back unchanged, as the API asks. Returns the last text and what it cost.
export async function converse({ system, messages, tools, effort = 'low', rounds = 6, use = client }) {
  const key = await readKey();
  if (!key) throw problem('Enter a Claude API key first.', 400);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const definitions = tools.map((t) => ({ name: t.name, description: t.description, input_schema: schemaOf(t.input) }));
  const history = [...messages];
  let input = 0, output = 0, model = MODEL;
  for (let round = 0; round < rounds; round++) {
    let answer;
    try {
      answer = await use(key).beta.messages.create({
        model: MODEL, max_tokens: 8_000, system, messages: history, tools: definitions, output_config: { effort },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      });
    } catch (e) { throw explainError(e); }
    const u = answer.usage;
    input += u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
    output += u.output_tokens;
    model = answer.model;
    if (answer.stop_reason === 'refusal') throw problem('Claude did not want to answer this.');
    if (answer.stop_reason === 'max_tokens') throw problem('The answer of Claude was not complete. Try again.');
    history.push({ role: 'assistant', content: answer.content });
    const calls = answer.content.filter((b) => b.type === 'tool_use');
    if (answer.stop_reason !== 'tool_use' || !calls.length) {
      const text = answer.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n\n').trim();
      return { text, model, inputTokens: input, outputTokens: output };
    }
    const results = [];
    for (const call of calls) {
      const tool = byName.get(call.name), parsed = tool?.input.safeParse(call.input);
      let content, isError = false;
      if (!tool) [content, isError] = [`No tool called ${call.name}.`, true];
      else if (!parsed.success) [content, isError] = [`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`, true];
      else {
        try { content = JSON.stringify(await tool.run(parsed.data)); }
        catch (e) { [content, isError] = [e.explain ? e.message : 'The tool failed.', true]; if (!e.explain) console.error(`Coach tool ${call.name}:`, e.message); }
      }
      results.push({ type: 'tool_result', tool_use_id: call.id, content, ...(isError && { is_error: true }) });
    }
    history.push({ role: 'user', content: results });
  }
  throw problem('The coach needed too many steps for this answer. Ask it more simply.');
}

// One question, one answer in the shape of `schema` (zod).
export async function ask({ system, content, schema, effort = 'low' }) {
  const key = await readKey();
  if (!key) throw problem('Enter a Claude API key first.', 400);
  let answer;
  try {
    answer = await client(key).beta.messages.parse({
      model: MODEL, max_tokens: 16_000, system, messages: [{ role: 'user', content }],
      output_config: { effort, format: betaZodOutputFormat(schema) },
      // If the model declines by mistake, Anthropic lets another model answer the same question.
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    });
  } catch (e) { throw explainError(e); }
  if (answer.stop_reason === 'refusal') throw problem('Claude did not want to answer this.');
  if (answer.stop_reason === 'max_tokens' || !answer.parsed_output) throw problem('The answer of Claude was not complete. Try again.');
  const u = answer.usage;
  return { data: answer.parsed_output, model: answer.model, outputTokens: u.output_tokens,
    inputTokens: u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) };
}
