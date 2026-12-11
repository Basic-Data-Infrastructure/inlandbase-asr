// Allow-listing forward proxy for the design-preview install: it opens a CONNECT tunnel to a
// host:port in ALLOW and answers 403 to everything else, so the install container, which sits on a
// network with no route out, reaches port 443 of the address registry.npmjs.org resolves to and no
// other. The tunnel is opaque: the client chooses the TLS server name inside it, so any site the
// registry's CDN serves from that address is reachable through it, and so is the registry itself.
// Runs from the same pinned node image as the install (build.sh DESIGN_IMAGE), so it adds no
// image of its own. Name resolution happens here, not in the install container.
import http from 'node:http'
import net from 'node:net'

const ALLOW = new Set((process.env.EGRESS_ALLOW || 'registry.npmjs.org:443').split(','))
const port = Number(process.env.EGRESS_PORT || 3128)

const server = http.createServer((req, res) => {
  console.log(`deny ${req.method} ${req.url}`)
  res.writeHead(403, { 'content-type': 'text/plain' })
  res.end('egress-proxy: only HTTPS CONNECT to an allow-listed host is permitted\n')
})

// A client socket gets no error handler from the server once 'connect' hands it over, and an
// unhandled socket error ends the process; so every socket gets one before anything is written to
// it, and a client that sends nothing for IDLE_MS is dropped.
const IDLE_MS = 120000
server.on('connect', (req, client, head) => {
  client.on('error', () => client.destroy())
  client.setTimeout(IDLE_MS, () => client.destroy())
  const target = (req.url || '').toLowerCase()
  if (!ALLOW.has(target)) {
    console.log(`deny CONNECT ${target}`)
    client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    return
  }
  const [host, p] = target.split(':')
  const upstream = net.connect(Number(p), host, () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head.length) upstream.write(head)
    upstream.pipe(client)
    client.pipe(upstream)
  })
  const drop = () => {
    upstream.destroy()
    client.destroy()
  }
  upstream.on('error', drop)
  client.on('error', drop)
  client.on('close', drop)
  upstream.setTimeout(IDLE_MS, drop)
})

server.listen(port, '0.0.0.0', () => console.log(`listening ${port}`))
