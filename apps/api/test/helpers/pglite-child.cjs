const net = require('node:net');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

function pgMsg(typeChar, payloadBuf) {
  const len = 4 + payloadBuf.length;
  const out = Buffer.alloc(1 + len);
  out.write(typeChar, 0, 1, 'ascii');
  out.writeInt32BE(len, 1);
  payloadBuf.copy(out, 5);
  return out;
}

function paramStatus(name, value) {
  return pgMsg('S', Buffer.from(`${name}\0${value}\0`, 'utf8'));
}

function buildStartupResponse() {
  const authOk = pgMsg('R', Buffer.from([0, 0, 0, 0]));
  const params = Buffer.concat([
    paramStatus('server_version', '16.4'),
    paramStatus('server_encoding', 'UTF8'),
    paramStatus('client_encoding', 'UTF8'),
    paramStatus('standard_conforming_strings', 'on'),
    paramStatus('integer_datetimes', 'on'),
    paramStatus('DateStyle', 'ISO, MDY'),
  ]);
  const keyData = Buffer.alloc(8);
  keyData.writeInt32BE(1, 0);
  keyData.writeInt32BE(12345, 4);
  return Buffer.concat([authOk, params, pgMsg('K', keyData), pgMsg('Z', Buffer.from('I', 'ascii'))]);
}

function filterProtocolOutput(rawBytes, allowReadyForQuery) {
  const buf = Buffer.from(rawBytes);
  const kept = [];
  let offset = 0;
  while (offset + 5 <= buf.length) {
    const type = String.fromCharCode(buf[offset]);
    const len = buf.readInt32BE(offset + 1);
    const total = 1 + len;
    if (offset + total > buf.length) break;
    const msg = buf.subarray(offset, offset + total);
    offset += total;

    // PGlite single-step execProtocolRaw appends ReadyForQuery ('Z') after every message
    // and DEBUG NoticeResponse ('N'). Only pass 'Z' when the client sent SimpleQuery ('Q') or Sync ('S').
    if (type === 'N') continue;
    if (type === 'Z' && !allowReadyForQuery) continue;
    kept.push(msg);
  }
  return Buffer.concat(kept);
}

async function main() {
  const migrationSqlPath = process.argv[2];
  const db = new PGlite();
  await db.waitReady;

  if (migrationSqlPath && fs.existsSync(migrationSqlPath)) {
    const sql = fs.readFileSync(migrationSqlPath, 'utf8').replace(/^\uFEFF/, '');
    await db.exec(sql);
  }

  let dbQueue = Promise.resolve();
  const sockets = new Set();

  const server = net.createServer((socket) => {
    sockets.add(socket);
    let startupDone = false;
    let buf = Buffer.alloc(0);

    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      dbQueue = dbQueue.then(async () => {
        while (buf.length > 0) {
          if (!startupDone) {
            if (buf.length < 8) return;
            const len = buf.readInt32BE(0);
            if (buf.length < len) return;
            const packet = buf.subarray(0, len);
            buf = buf.subarray(len);

            if (len === 8 && packet.readInt32BE(4) === 80877103) {
              socket.write(Buffer.from('N'));
              continue;
            }
            startupDone = true;
            socket.write(buildStartupResponse());
          } else {
            if (buf.length < 5) return;
            const len = 1 + buf.readInt32BE(1);
            if (buf.length < len) return;
            const packet = buf.subarray(0, len);
            buf = buf.subarray(len);

            const pktType = String.fromCharCode(packet[0]);
            if (pktType === 'X') {
              socket.end();
              return;
            }
            const res = await db.execProtocolRaw(new Uint8Array(packet));
            const filtered = filterProtocolOutput(res, pktType === 'Q' || pktType === 'S');
            if (filtered.length > 0) socket.write(filtered);
          }
        }
      }).catch((err) => {
        console.error('Protocol error:', err);
        socket.destroy();
      });
    });
  });

  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    if (process.send) process.send({ ready: true, port });
  });

  process.on('SIGTERM', async () => {
    for (const s of sockets) s.destroy();
    server.close();
    await db.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
