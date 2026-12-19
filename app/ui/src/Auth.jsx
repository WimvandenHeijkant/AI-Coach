import { Badge, Card, Notice } from './ui.jsx';

const PROBLEMS = {
  forbidden: 'Your account does not have access. Ask for the required group in your identity provider.',
  expired: 'The sign-in took too long or was started in another tab. Try again.',
  unavailable: 'The identity provider cannot be reached. Try again later.',
  failed: 'Signing in failed. The reason is in the log of the web container.',
};

export function SignIn() {
  const problem = PROBLEMS[new URLSearchParams(window.location.search).get('signin')];
  return (
    <Card className="max-w-sm mx-auto mt-16 p-6 text-center">
      <h1 className="text-xl font-bold mb-4">Sign in to AI Coach</h1>
      {problem && <Notice tone="danger" className="mb-4 text-left">{problem}</Notice>}
      <a href="api/auth/login" className="inline-block px-4 py-2 rounded bg-primary hover:bg-primary-hover text-white text-sm font-medium">Sign in</a>
    </Card>
  );
}

export const Code = ({ children }) => <code className="px-1 py-0.5 rounded bg-surface-raised border border-border text-xs break-all">{children}</code>;

// Read-only on purpose, as in Identity Atlas: the settings are in .env on the host.
export function AuthPage({ auth }) {
  const here = new URL('.', window.location.href).href.split(/[?#]/)[0];
  const { issuer, clientId, requiredGroup, baseUrl } = auth.settings;
  const rows = [['Issuer', issuer], ['Client ID', clientId], ['Required group', requiredGroup || 'Anyone your provider lets in'], ['Address', baseUrl]];
  return (
    <div className="space-y-6 max-w-4xl">
      <h1 className="text-2xl font-bold">Authentication</h1>
      <Card className="p-5">
        <h2 className="font-semibold flex items-center gap-2">Sign-in <Badge tone={auth.enabled ? 'success' : 'warning'}>{auth.enabled ? 'On' : 'Off'}</Badge></h2>
        {auth.enabled ? (
          <dl className="mt-3 grid sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-sm">
            {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-text-muted">{label}</dt><dd className="break-all">{value}</dd></div>)}
          </dl>
        ) : <p className="text-sm text-text-muted mt-1">Anyone who can open this address can see your data and change settings. Turn sign-in on before publishing it.</p>}
      </Card>
      <Card className="p-5 text-sm">
        <h2 className="font-semibold mb-3">Set up with Authentik</h2>
        <ol className="list-decimal pl-5 space-y-3">
          <li>In Authentik, go to <b>Applications → Applications → Create with provider</b>. Use the name <Code>AI Coach</Code> and the slug <Code>ai-coach</Code>.</li>
          <li>Choose <b>OAuth2/OpenID Provider</b> with client type <b>Confidential</b>, and add this redirect URI with matching mode <b>Strict</b>:<br /><Code>{here}api/auth/callback</Code></li>
          <li>Under <b>Bindings</b>, add your own user or group. Without a binding, every Authentik user can sign in.</li>
          <li>On the host, add these lines to <Code>.env</Code>, with the ID and secret from the provider:
            <pre className="mt-2 p-3 bg-canvas border border-border rounded text-xs overflow-x-auto">{`AUTH_ENABLED=true
OIDC_ISSUER=https://<your Authentik address>/application/o/ai-coach/
OIDC_CLIENT_ID=<client ID>
OIDC_CLIENT_SECRET=<client secret>
PUBLIC_BASE_URL=${here}`}</pre></li>
          <li>Apply it with <Code>docker compose up -d</Code> and reload this page.</li>
        </ol>
        <p className="text-text-muted mt-4">Optional: <Code>OIDC_REQUIRED_GROUP</Code> also checks here that someone is in that group. Locked out? Set <Code>AUTH_ENABLED=false</Code> and run <Code>docker compose up -d</Code> again.</p>
      </Card>
    </div>
  );
}
