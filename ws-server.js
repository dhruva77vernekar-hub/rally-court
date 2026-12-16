const crypto = require('crypto');
const { EventEmitter } = require('events');

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OPCODE_CONTINUATION = 0x0;
const OPCODE_TEXT = 0x1;
const OPCODE_BINARY = 0x2;
const OPCODE_CLOSE = 0x8;
const OPCODE_PING = 0x9;
const OPCODE_PONG = 0xa;

function encodeFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const length = payloadBuffer.length;
  let header;

  if (length < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }

  return Buffer.concat([header, payloadBuffer]);
}

class WebSocketClient extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentOpcode = null;
    this.closed = false;

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('close', () => this._handleClose());
    socket.on('error', (err) => {
      if (!this.closed) {
        this.emit('error', err);
        this._handleClose();
      }
    });
  }

  get isOpen() {
    return !this.closed && !this.socket.destroyed && this.socket.writable;
  }

  send(data) {
    if (!this.isOpen) return;
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    this.socket.write(encodeFrame(OPCODE_TEXT, Buffer.from(text, 'utf8')));
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    if (this.isOpen) {
      const reasonBuf = Buffer.from(reason, 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this.socket.write(encodeFrame(OPCODE_CLOSE, payload));
    }
    this.socket.end();
    this._handleClose();
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }

  _onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const firstByte = this.buffer[0];
      const secondByte = this.buffer[1];
      const fin = Boolean(firstByte & 0x80);
      const opcode = firstByte & 0x0f;
      const masked = Boolean(secondByte & 0x80);
      let payloadLength = secondByte & 0x7f;
      let offset = 2;

      if (payloadLength === 126) {
        if (this.buffer.length < 4) return;
        payloadLength = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLength === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(1024 * 1024)) {
          this.close(1009, 'Frame too large');
          return;
        }
        payloadLength = Number(bigLen);
        offset = 10;
      }

      const maskSize = masked ? 4 : 0;
      if (this.buffer.length < offset + maskSize + payloadLength) return;

      let payload = this.buffer.subarray(offset + maskSize, offset + maskSize + payloadLength);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLength);
        for (let i = 0; i < payloadLength; i += 1) {
          unmasked[i] = payload[i] ^ mask[i & 3];
        }
        payload = unmasked;
      }

      this.buffer = this.buffer.subarray(offset + maskSize + payloadLength);
      this._processFrame(fin, opcode, payload);
    }
  }

  _processFrame(fin, opcode, payload) {
    if (opcode === OPCODE_CLOSE) {
      if (this.isOpen) {
        this.socket.write(encodeFrame(OPCODE_CLOSE, payload.subarray(0, 2)));
      }
      this.socket.end();
      this._handleClose();
      return;
    }

    if (opcode === OPCODE_PING) {
      if (this.isOpen) {
        this.socket.write(encodeFrame(OPCODE_PONG, payload));
      }
      return;
    }

    if (opcode === OPCODE_PONG) {
      return;
    }

    if (opcode === OPCODE_TEXT || opcode === OPCODE_BINARY) {
      if (fin) {
        if (opcode === OPCODE_TEXT) {
          this.emit('message', payload.toString('utf8'));
        }
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }

    if (opcode === OPCODE_CONTINUATION && this.fragmentOpcode !== null) {
      this.fragments.push(payload);
      if (fin) {
        const fullPayload = Buffer.concat(this.fragments);
        const origOpcode = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = null;
        if (origOpcode === OPCODE_TEXT) {
          this.emit('message', fullPayload.toString('utf8'));
        }
      }
    }
  }
}

function attachWebSocketServer(httpServer, onConnection) {
  httpServer.on('upgrade', (req, socket) => {
    const upgradeHeader = (req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgradeHeader !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '\r\n',
    ];

    socket.setNoDelay(true);
    socket.write(headers.join('\r\n'));

    const client = new WebSocketClient(socket);
    onConnection(client, req);
  });
}

module.exports = { attachWebSocketServer };
