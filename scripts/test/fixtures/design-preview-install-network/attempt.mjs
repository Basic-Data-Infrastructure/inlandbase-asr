// One network attempt from a container on the install network, reported as a single line
// "result: <outcome>", so a test can assert the exact outcome and the transcript shows it.
//
//   fetch <url>              an HTTP(S) request through the proxy in HTTPS_PROXY / HTTP_PROXY:
//                            "status <code>" or "error <code>"
//   connect <host:port>      a CONNECT to the proxy: "status <code>" or "error <code>"
//   get <url>                a plain-HTTP proxy request (absolute URL) to the proxy: the same
//   tcp <host> <port>        a direct TCP connection, ignoring any proxy: "connected" or "error <code>"
//   dns <name>               a name lookup: "address <ip>" or "error <code>"
//   reset <host:port> <n>    n CONNECTs to the proxy, each reset by the client right after it is sent
//   ipv6                     the container's IPv6 addresses but loopback: "ipv6 none" or "ipv6 <list>"
//
// Exits 0 whatever the outcome; the test decides what is expected.
import net from 'node:net'
import dns from 'node:dns/promises'
import fs from 'node:fs'

const [mode, a, b] = process.argv.slice(2)
const proxy = new URL(process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://proxy-not-set:3128')
const report = (outcome) => {
  console.log(`result: ${outcome}`)
  process.exit(0)
}
const code = (e) => e?.cause?.code || e?.code || e?.cause?.message || e?.message || String(e)

if (mode === 'fetch') {
  fetch(a, { signal: AbortSignal.timeout(8000), redirect: 'manual' }).then(
    (r) => report(`status ${r.status}`),
    (e) => report(`error ${code(e)}`),
  )
} else if (mode === 'connect' || mode === 'get') {
  // Written on a raw socket, so no proxy setting of node's own rewrites the request.
  const line = mode === 'connect' ? `CONNECT ${a} HTTP/1.1\r\nHost: ${a}` : `GET ${a} HTTP/1.1\r\nHost: ${new URL(a).host}`
  const s = net.connect({ host: proxy.hostname, port: Number(proxy.port), timeout: 8000 }, () => s.write(`${line}\r\n\r\n`))
  let got = ''
  s.on('data', (d) => {
    got += d
    const m = /^HTTP\/1\.[01] (\d{3})/.exec(got)
    if (m) {
      s.destroy()
      report(`status ${m[1]}`)
    }
  })
  s.on('timeout', () => report('error timeout'))
  s.on('error', (e) => report(`error ${code(e)}`))
  s.on('end', () => report(`error closed without a status`))
} else if (mode === 'tcp') {
  const s = net.connect({ host: a, port: Number(b), timeout: 5000 })
  s.on('connect', () => report('connected'))
  s.on('timeout', () => report('error timeout'))
  s.on('error', (e) => report(`error ${code(e)}`))
} else if (mode === 'dns') {
  dns.lookup(a).then(
    (r) => report(`address ${r.address}`),
    (e) => report(`error ${code(e)}`),
  )
} else if (mode === 'reset') {
  let left = Number(b)
  const once = () => {
    let connected = false
    const s = net.connect({ host: proxy.hostname, port: Number(proxy.port) }, () => {
      connected = true
      s.write(`CONNECT ${a} HTTP/1.1\r\nHost: ${a}\r\n\r\n`, () => {
        s.resetAndDestroy()
        if (--left > 0) setTimeout(once, 20)
        else setTimeout(() => report(`reset ${b}`), 200)
      })
    })
    // An error before the CONNECT is sent means the proxy is not there to reset.
    s.on('error', (e) => {
      if (!connected) report(`error ${code(e)} after ${Number(b) - left} resets`)
    })
  }
  once()
} else if (mode === 'ipv6') {
  let table = ''
  try {
    table = fs.readFileSync('/proc/net/if_inet6', 'utf8')
  } catch {}
  const found = table
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f.length >= 6 && f[5] !== 'lo')
    .map((f) => `${f[0]}%${f[5]}`)
  report(found.length ? `ipv6 ${found.join(',')}` : 'ipv6 none')
} else {
  console.error(`unknown mode ${mode}`)
  process.exit(2)
}
