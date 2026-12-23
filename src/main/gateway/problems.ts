/** Problems of the gateway, in the namespace of Nexus: the window tells them apart by `type`. */

export const namespace = 'urn:meety-nexus:';

export const problem = (status: number, type: string, headers: Record<string, string> = {}) =>
  Response.json({ type: namespace + type }, { status, headers });

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const typeOf = (value: unknown) =>
  isRecord(value) && typeof value.type === 'string' ? value.type : undefined;
