import { useApi } from './api.js';
import { Code } from './Auth.jsx';
import { moment } from './format.js';
import { Badge, Card, Notice, Table } from './ui.jsx';

export default function AssistantsPage({ auth }) {
  const { data, error } = useApi('assistants', 10000);
  if (!data) return error && <Notice tone="danger">{error}</Notice>;
  const idp = auth.settings?.issuer ? new URL(auth.settings.issuer).origin : 'https://<your Authentik address>';
  return (
    <div className="space-y-6 max-w-5xl">
      <h1 className="text-2xl font-bold">AI assistants</h1>
      <Card className="p-5 text-sm">
        <h2 className="font-semibold flex items-center gap-2 text-base">MCP server <Badge tone={data.enabled ? 'success' : 'neutral'}>{data.enabled ? 'On' : 'Off'}</Badge></h2>
        <p className="mt-2">Lets Claude or ChatGPT read your training data, so you can ask questions about it. They can also save what you tell them as notes. They cannot change measured data, and every call is listed below.</p>
        <p className="mt-2 text-text-muted">What an assistant reads is sent to its supplier. GPS coordinates, places, personal details and device numbers are left out, except for what is in your notes or in the name of an activity. Garmin often starts that name with the town.</p>
        {data.enabled && (
          <dl className="mt-3 grid sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-1">
            {[['Address', data.resource], ['Client ID', data.clientId], ['Issuer', data.issuer]].map(([k, v]) => <div key={k} className="contents"><dt className="text-text-muted">{k}</dt><dd className="break-all">{v}</dd></div>)}
          </dl>
        )}
      </Card>
      <Card className="p-5 text-sm">
        <details open={!data.enabled}>
          <summary className="font-semibold text-base cursor-pointer">1. Turn it on with Authentik</summary>
          {!auth.enabled && <Notice tone="warning" className="mt-3">Turn sign-in on first, on the Authentication page.</Notice>}
          <ol className="list-decimal pl-5 space-y-3 mt-3">
            <li>Go to <b>Applications → Applications → Create with provider</b>. Use the name <Code>AI Coach MCP</Code> and the slug <Code>ai-coach-mcp</Code>. This is a second application, next to the one for this website.</li>
            <li>Choose <b>OAuth2/OpenID Provider</b> with client type <b>Confidential</b> and a <b>signing key</b> (RS256). Add this redirect URI with matching mode <b>Strict</b>, for Claude:<br /><Code>https://claude.ai/api/mcp/auth_callback</Code></li>
            <li>Under the advanced settings, add the scope <Code>offline_access</Code> to the selected scopes, next to openid, email and profile. Without it you have to sign in again all the time.</li>
            <li>Under <b>Bindings</b>, add your own user or group. Without a binding, every Authentik user can read your data.</li>
            <li>On the host, add these lines to <Code>.env</Code>. The client secret does not go here; you enter it in Claude and ChatGPT.
              <pre className="mt-2 p-3 bg-canvas border border-border rounded text-xs overflow-x-auto">{`MCP_OIDC_ISSUER=${idp}/application/o/ai-coach-mcp/\nMCP_OIDC_CLIENT_ID=<client ID>`}</pre></li>
            <li>Apply it with <Code>docker compose up -d</Code> and reload this page.</li>
          </ol>
        </details>
      </Card>
      <Card className="p-5 text-sm">
        <h2 className="font-semibold text-base">2. Connect an assistant</h2>
        <p className="mt-2 text-text-muted">Claude and ChatGPT connect from the internet, so this address must be reachable from outside your network.</p>
        <div className="grid md:grid-cols-2 gap-6 mt-3">
          <div><h3 className="font-semibold">Claude</h3>
            <ol className="list-decimal pl-5 space-y-2 mt-2">
              <li>Go to <a className="text-primary dark:text-info hover:underline" href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Customize → Connectors</a> → <b>Add custom connector</b>.</li>
              <li>Address: <Code>{data.resource}</Code></li>
              <li>Choose <b>OAuth</b>, then <b>Your own OAuth client</b>, and enter the client ID and secret.</li>
              <li>Choose <b>Connect</b> and sign in.</li>
            </ol></div>
          <div><h3 className="font-semibold">ChatGPT</h3>
            <ol className="list-decimal pl-5 space-y-2 mt-2">
              <li>Turn on <b>developer mode</b> in the settings. Whether you can depends on your plan.</li>
              <li>Add a custom MCP server or app with the address <Code>{data.resource}</Code> and <b>OAuth</b>.</li>
              <li>Choose your own (user-defined) OAuth client and enter the client ID and secret.</li>
              <li>Copy the <b>callback URL</b> ChatGPT shows and add it in Authentik as a second redirect URI.</li>
              <li>Save and sign in.</li>
            </ol></div>
        </div>
      </Card>
      <section>
        <h2 className="text-lg font-semibold mb-3">Latest calls</h2>
        <Table rows={data.calls} rowKey={(r) => r.id} empty="Nothing asked yet." columns={[
          { label: 'When', render: (r) => <span className="whitespace-nowrap">{moment(r.calledAt)}</span> },
          { label: 'Who', render: (r) => r.userName ?? '–' },
          { label: 'Assistant', render: (r) => r.client ?? '–' },
          { label: 'Asked for', render: (r) => data.tools.find((t) => t.name === r.tool)?.title ?? r.tool },
          { label: 'With', render: (r) => <span className="text-xs break-all">{Object.entries(r.arguments ?? {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '–'}</span> },
          { label: 'Result', render: (r) => <Badge tone={r.ok ? 'success' : 'warning'}>{r.ok ? 'Answered' : 'Refused or failed'}</Badge> },
        ]} />
      </section>
    </div>
  );
}
