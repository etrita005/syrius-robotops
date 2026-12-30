import { createServer, isIP, type Server, type Socket } from 'node:net';
import { Client } from 'ssh2';
import { createLogger } from '../logger/index.js';

const log = createLogger('NavigationChannels');
const local = '127.0.0.1';
const monitorPort = 10081;
let warnedAboutHostKeys = false;

function validPort(port: number) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export interface NavigationConnection {
  address: string;
  ssh?: {
    port: number;
    username: string;
    password: string;
    verifyHost?: (address: string, port: number, key: Buffer) => boolean;
  };
}

export interface Endpoints {
  marie: string;
  vrs: string | null;
  monitorUrl?: string;
}

// Owned by the device controller, never by a visualization page or its WS lease.
export class NavigationChannels {
  private readonly servers = new Set<Server>();
  private readonly sockets = new Set<Socket>();
  private readonly abort = new AbortController();
  private ssh?: Client;

  get signal() {
    return this.abort.signal;
  }

  close() {
    if (this.signal.aborted) return;
    this.abort.abort();
    for (const server of this.servers) server.close();
    for (const socket of this.sockets) socket.destroy();
    this.ssh?.destroy();
  }

  async open(
    { address, ssh }: NavigationConnection,
    vrsPort: number | null,
    mariePort = 10039,
    withMonitor = false,
  ): Promise<Endpoints> {
    this.signal.throwIfAborted();
    if (!isIP(address) && !/^[a-z0-9][a-z0-9.-]*$/i.test(address)) throw new Error('INVALID_DEVICE_HOST');
    if (
      (ssh && !validPort(ssh.port)) ||
      !validPort(mariePort) ||
      mariePort === monitorPort ||
      (vrsPort !== null && (!validPort(vrsPort) || vrsPort === monitorPort))
    ) {
      throw new Error('INVALID_NAVIGATION_PORT');
    }
    let host = isIP(address) === 6 ? `[${address}]` : address;
    let monitorUrl: string | undefined;
    if (ssh) {
      const verifyHost = ssh.verifyHost;
      if (!verifyHost && !warnedAboutHostKeys) {
        warnedAboutHostKeys = true;
        log.warn('No SSH host fingerprints configured for navigation');
      }
      const client = (this.ssh = new Client());
      try {
        await new Promise<void>((resolve, reject) => {
          const failed = () => {
            reject(new Error('SSH_UNAVAILABLE'));
            this.close();
          };
          client.on('error', failed).once('close', failed).once('end', failed).once('ready', resolve);
          client.connect({
            host: address,
            port: ssh.port,
            username: ssh.username,
            password: ssh.password,
            readyTimeout: 5000,
            keepaliveInterval: 5000,
            hostVerifier: verifyHost ? (key: Buffer) => verifyHost(address, ssh.port, key) : undefined,
          });
        });
        host = local;
        mariePort = await this.forward(client, mariePort);
        if (vrsPort !== null) vrsPort = await this.forward(client, vrsPort);
        if (withMonitor) monitorUrl = `ws://${local}:${await this.forward(client, monitorPort)}`;
      } catch (error) {
        this.close();
        throw error;
      }
    }
    this.signal.throwIfAborted();
    return { monitorUrl, marie: `http://${host}:${mariePort}`, vrs: vrsPort === null ? null : `${host}:${vrsPort}` };
  }

  private async forward(client: Client, port: number): Promise<number> {
    this.signal.throwIfAborted();
    const server = createServer((socket) => {
      this.sockets.add(socket);
      socket.on('error', () => socket.destroy()).once('close', () => this.sockets.delete(socket));
      try {
        client.forwardOut(local, socket.remotePort!, local, port, (error, channel) => {
          if (error) return socket.destroy();
          channel.on('error', () => socket.destroy());
          if (socket.destroyed) return channel.destroy();
          socket.once('close', () => channel.destroy());
          channel.once('close', () => socket.destroy());
          socket.pipe(channel).pipe(socket);
        });
      } catch {
        socket.destroy();
      }
    });
    this.servers.add(server);
    return new Promise((resolve, reject) => {
      server.on('error', () => {
        reject(new Error('SSH_LISTEN_FAILED'));
        this.close();
      });
      server.once('close', () => reject(new Error('SSH_CLOSED')));
      server.listen({ host: local, port: 0, signal: this.signal }, () => {
        const bound = server.address();
        if (!bound || typeof bound === 'string') return reject(new Error('SSH_LISTEN_FAILED'));
        resolve(bound.port);
      });
    });
  }
}
