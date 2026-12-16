// Can a phone reach the recorder? Finds the likely blockers on this computer and says how
// to fix each. Read-only: it never changes a setting.
import { fileURLToPath } from 'node:url';
import { IS_MAC, IS_WIN, run, which } from './util.mjs';

const PS_SCRIPT = fileURLToPath(new URL('./net-windows.ps1', import.meta.url));

const covers = (profileList, profile) => /\bany\b/i.test(profileList) || profileList.toLowerCase().split(/[\s,]+/).includes(profile.toLowerCase());

/** Pure decision logic for Windows (unit tested). facts: the JSON net-windows.ps1 prints. */
export function windowsAdvice(facts, adapterName) {
  const problems = [];
  const profiles = facts.profiles || [];
  const net = profiles.find((p) => p.alias === adapterName) || (profiles.length === 1 ? profiles[0] : null);
  if (!net) return { problems, network: null };
  const category = net.category === 'DomainAuthenticated' ? 'Domain' : net.category;
  const fw = (facts.firewall || []).find((f) => f.profile === category);
  if (fw && fw.enabled === 'False') return { problems, network: { ...net, category } };
  const rules = (facts.rules || []).filter((r) => covers(r.profile, category));
  const blocked = rules.some((r) => r.action === 'Block');
  const allowed = rules.some((r) => r.action === 'Allow');
  const toPrivate = `Make "${net.name}" a private network: Settings → Network & internet → ${adapterName.match(/ethernet/i) ? 'Ethernet' : 'Wi-Fi'} → ${net.name} → Network profile type → Private network. Do this only for networks you trust (your home, office, or your own phone's hotspot).`;
  if (blocked) {
    problems.push({
      title: `Windows Firewall blocks Node.js on ${category.toLowerCase()} networks, so the phone cannot connect.`,
      fix: category === 'Public'
        ? toPrivate
        : 'Allow it: Windows Security → Firewall & network protection → Allow an app through firewall → Change settings → tick "Private" for every Node.js entry.',
    });
  } else if (!allowed && category === 'Public') {
    const privateOk = (facts.rules || []).some((r) => r.action === 'Allow' && covers(r.profile, 'Private'));
    problems.push({
      title: `Windows treats "${net.name}" as a public network${privateOk ? ', and Node.js is only allowed through the firewall on private ones' : ''}, so the phone cannot connect.`,
      fix: toPrivate,
    });
  } else if (!allowed) {
    problems.push({
      title: 'Node.js has no firewall permission yet.',
      fix: 'Windows will show a "Windows Security Alert" for Node.js in a moment: tick "Private networks" and click Allow. (No alert? It was dismissed before; allow Node.js under Windows Security → Allow an app through firewall.)',
    });
  }
  return { problems, network: { ...net, category } };
}

/** Check this computer for anything that would stop a phone connecting. Never throws. */
export async function phoneReachability(adapterName) {
  try {
    if (IS_WIN) {
      const ps = which('powershell') || which('pwsh');
      if (!ps) return { problems: [] };
      const r = await run(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS_SCRIPT, '-Node', process.execPath], { timeout: 20000 });
      return windowsAdvice(JSON.parse(r.stdout.trim() || '{}'), adapterName);
    }
    if (IS_MAC) {
      const r = await run('/usr/libexec/ApplicationFirewall/socketfilterfw', ['--getglobalstate'], { timeout: 5000 });
      const on = /enabled/i.test(r.stdout) && !/disabled/i.test(r.stdout);
      return { problems: on ? [{ title: 'The macOS firewall is on.', fix: 'If macOS asks whether "node" may accept incoming connections, click Allow.' }] : [] };
    }
    if (which('ufw')) return { problems: [], hint: 'If the phone cannot connect, your firewall (ufw) may be blocking the port: sudo ufw allow <port>/tcp' };
  } catch { /* advice is best effort */ }
  return { problems: [] };
}

/** What to check when a phone has not connected at all. */
export function troubleshooting({ port, firewallProblem = false }) {
  return [
    'The phone has not reached this computer yet. Check:',
    '  • Both are on the same network. On a phone hotspot, the computer joins the phone\'s Wi-Fi; that works too.',
    '  • The phone is not on mobile data with Wi-Fi off (unless it is the hotspot itself).',
    '  • Guest and public Wi-Fi (hotels, cafés, some offices) often stop devices seeing each other. Use your phone\'s hotspot instead.',
    IS_WIN
      ? (firewallProblem ? '  • Windows Firewall: apply the fix shown above first.' : '  • Windows Firewall looked fine for this network, so the problem is more likely the network itself.')
      : `  • Your firewall allows incoming connections on port ${port}.`,
    '  • VPNs on either device can get in the way; pause them while recording.',
    '  • Still stuck? Record with the phone\'s voice-memo app instead and copy the files across (see the README: "No connection?").',
  ].join('\n');
}

