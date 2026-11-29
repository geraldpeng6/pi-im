import Docker from "dockerode";

const SOCKET = process.env.DOCKER_SOCKET ?? "/var/run/docker.sock";

export interface CreateAppOptions {
  name: string;
  image: string;
  containerPort: number;
  hostPort: number;
  id: string;
  env?: Record<string, string>;
  volumeName?: string;
  volumePath?: string;
  memoryMb?: number;
}

export interface ContainerInfo {
  id: string;
  running: boolean;
  health?: "starting" | "healthy" | "unhealthy" | "none";
}

/** Narrow Docker surface the runtime needs, so tests can swap it out. */
export interface DockerDriver {
  pull(image: string, onProgress: (message: string) => void): Promise<void>;
  create(options: CreateAppOptions): Promise<string>;
  start(containerId: string): Promise<void>;
  stop(containerId: string): Promise<void>;
  remove(containerId: string): Promise<void>;
  removeVolume(volumeName: string): Promise<void>;
  /** `undefined` when the container does not exist. */
  inspect(containerId: string): Promise<ContainerInfo | undefined>;
  logs(containerId: string, tail: number): Promise<string>;
}

function statusCode(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) return undefined;
  return typeof error.statusCode === "number" ? error.statusCode : undefined;
}

/** Docker multiplexes stdout/stderr with 8-byte frame headers; drop them when present. */
function demux(buffer: Buffer): string {
  const parts: Buffer[] = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const type = buffer[offset];
    const size = buffer.readUInt32BE(offset + 4);
    if (type !== 0 && type !== 1 && type !== 2) return buffer.toString("utf8");
    if (offset + 8 + size > buffer.length) break;
    parts.push(buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size;
  }
  if (offset === buffer.length) return Buffer.concat(parts).toString("utf8");
  return buffer.toString("utf8");
}

export function createDocker(socketPath = SOCKET): DockerDriver {
  const docker = new Docker({ socketPath });

  return {
    async pull(image, onProgress) {
      const pulled = Promise.withResolvers<void>();
      docker.pull(image, (error: Error | null, stream?: NodeJS.ReadableStream) => {
        if (error) return pulled.reject(error);
        if (!stream) return pulled.reject(new Error(`Docker returned no progress stream for ${image}.`));
        docker.modem.followProgress(
          stream,
          (finished: Error | null) => (finished ? pulled.reject(finished) : pulled.resolve()),
          (event: { status?: string; id?: string }) => {
            if (event.status) onProgress(event.id ? `${event.id}: ${event.status}` : event.status);
          },
        );
      });
      return pulled.promise;
    },

    async create(options) {
      const volume = options.volumeName && options.volumePath;
      const container = await docker.createContainer({
        name: options.name,
        Image: options.image,
        Labels: { "pi.app": options.id },
        ...(options.env ? { Env: Object.entries(options.env).map(([key, value]) => `${key}=${value}`) } : {}),
        ExposedPorts: { [`${options.containerPort}/tcp`]: {} },
        HostConfig: {
          PortBindings: { [`${options.containerPort}/tcp`]: [{ HostPort: String(options.hostPort) }] },
          RestartPolicy: { Name: "unless-stopped" },
          ...(volume ? { Binds: [`${options.volumeName}:${options.volumePath}`] } : {}),
          ...(options.memoryMb ? { Memory: options.memoryMb * 1024 * 1024 } : {}),
        },
      });
      return container.id;
    },

    async start(containerId) {
      await docker.getContainer(containerId).start();
    },

    async stop(containerId) {
      try {
        await docker.getContainer(containerId).stop({ t: 10 });
      } catch (error) {
        if (statusCode(error) !== 304 && statusCode(error) !== 404) throw error;
      }
    },

    async remove(containerId) {
      try {
        await docker.getContainer(containerId).remove({ force: true, v: true });
      } catch (error) {
        if (statusCode(error) !== 404) throw error;
      }
    },

    async removeVolume(volumeName) {
      try {
        await docker.getVolume(volumeName).remove();
      } catch (error) {
        if (statusCode(error) !== 404) throw error;
      }
    },

    async inspect(containerId) {
      try {
        const info = await docker.getContainer(containerId).inspect();
        const health = info.State?.Health?.Status as ContainerInfo["health"];
        return { id: info.Id, running: Boolean(info.State?.Running), ...(health ? { health } : {}) };
      } catch (error) {
        if (statusCode(error) === 404) return undefined;
        throw error;
      }
    },

    async logs(containerId, tail) {
      const buffer = await docker.getContainer(containerId).logs({
        stdout: true,
        stderr: true,
        tail,
        timestamps: false,
      });
      return demux(buffer);
    },
  };
}
