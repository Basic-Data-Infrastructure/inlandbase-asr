// The install network's self-check (install-network.sh install_network_check). Runs in a container
// started exactly as a design's install is, before any design is installed, and probes what must
// hold there; one line per probe, "ok <probe>: <detail>" or "FAIL <probe>: <detail>", and exit 1 when
// any probe fails, so a Docker that ignores an option or is too old refuses the install instead of
// running it on a network that leaks.
//
//   node install-check.mjs <Docker host address>...     proxy from HTTPS_PROXY
//
// The Docker host's addresses are the ones Docker reports: the install network's gateway, when its
// bridge holds one, and the default bridge's. A connect that is answered, even refused, means the host
// is reachable; only no route, no address to send from, or no answer counts as unreachable.
import fs from 'node:fs'
import net from 'node:net'
import dns from 'node:dns/promises'

const hosts = process.argv.slice(2)
const proxy = new URL(process.env.HTTPS_PROXY || 'http://proxy-not-set:3128')
const HOST_PORTS = [22, 80, 443, 2375, 2376, 6443, 8080, 10250]
const UNREACHABLE = new Set(['ENETUNREACH', 'EHOSTUNREACH', 'EADDRNOTAVAIL', 'timeout'])

const tcp = (host, port) =>
  new Promise((done) => {
    const s = net.connect({ host, port, timeout: 3000 })
    s.on('connect', () => {
      s.destroy()
      done('connected')
    })
    s.on('timeout', () => {
      s.destroy()
      done('timeout')
    })
    s.on('error', (e) => done(e.code || String(e)))
  })

const connectStatus = (target) =>
  new Promise((done) => {
    const s = net.connect({ host: proxy.hostname, port: Number(proxy.port), timeout: 8000 }, () =>
      s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`),
    )
    let got = ''
    s.on('data', (d) => {
      got += d
      const m = /^HTTP\/1\.[01] (\d{3})/.exec(got)
      if (m) {
        s.destroy()
        done(m[1])
      }
    })
    s.on('timeout', () => {
      s.destroy()
      done('timeout')
    })
    s.on('error', (e) => done(e.code || String(e)))
    s.on('end', () => done('closed'))
  })

const probes = {
  async 'Docker host'() {
    if (!hosts.length) return [false, 'no host address given']
    const tried = await Promise.all(
      hosts.flatMap((h) => HOST_PORTS.map(async (p) => [`${h}:${p}`, await tcp(h, p)])),
    )
    const reached = tried.filter(([, r]) => !UNREACHABLE.has(r))
    return reached.length
      ? [false, reached.map(([t, r]) => `${t} ${r}`).join(', ')]
      : [true, `${tried.length} connects to ${hosts.join(', ')} unanswered`]
  },
  async 'no route out'() {
    // A route with the gateway flag (0x2) leads off the network's own subnet.
    const routes = fs.readFileSync('/proc/net/route', 'utf8').trim().split('\n').slice(1)
    const via = routes.map((l) => l.trim().split(/\s+/)).filter((f) => parseInt(f[3], 16) & 2)
    return via.length ? [false, `routes via a gateway on ${via.map((f) => f[0]).join(', ')}`] : [true, `${routes.length} on-link routes only`]
  },
  async IPv6() {
    let table = ''
    try {
      table = fs.readFileSync('/proc/net/if_inet6', 'utf8')
    } catch {}
    const found = table
      .split('\n')
      .map((l) => l.trim().split(/\s+/))
      .filter((f) => f.length >= 6 && f[5] !== 'lo')
    return found.length ? [false, `addresses on ${found.map((f) => f[5]).join(', ')}`] : [true, 'no address but loopback']
  },
  async 'external DNS'() {
    const looked = await Promise.all(
      ['registry.npmjs.org', 'example.com'].map((n) =>
        dns.lookup(n).then(
          (r) => `${n} resolved to ${r.address}`,
          () => null,
        ),
      ),
    )
    const resolved = looked.filter(Boolean)
    return resolved.length ? [false, resolved.join(', ')] : [true, 'external names do not resolve']
  },
  async 'public IP'() {
    const tried = await Promise.all(['1.1.1.1:443', '8.8.8.8:53'].map(async (t) => [t, await tcp(t.split(':')[0], Number(t.split(':')[1]))]))
    const reached = tried.filter(([, r]) => !UNREACHABLE.has(r))
    return reached.length ? [false, reached.map(([t, r]) => `${t} ${r}`).join(', ')] : [true, 'no answer']
  },
  async 'proxy allows the registry'() {
    const status = await connectStatus('registry.npmjs.org:443')
    return [status === '200', `CONNECT registry.npmjs.org:443 -> ${status}`]
  },
  async 'proxy refuses another host'() {
    const status = await connectStatus('example.com:443')
    return [status === '403', `CONNECT example.com:443 -> ${status}`]
  },
}

const results = await Promise.all(
  Object.entries(probes).map(async ([name, probe]) => {
    try {
      return [name, ...(await probe())]
    } catch (e) {
      return [name, false, `the probe failed: ${e.message || e}`]
    }
  }),
)
for (const [name, ok, detail] of results) console.log(`${ok ? 'ok' : 'FAIL'} ${name}: ${detail}`)
process.exit(results.every(([, ok]) => ok) ? 0 : 1)
