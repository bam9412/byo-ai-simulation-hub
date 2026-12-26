export declare const BOARD_COOKIE: string;
export declare const WORKSTATION_COOKIE: string;
export declare const SHELL_COOKIE: string;
export declare const SHELL_UNLOCK_MINUTES: number;
export declare const SHELL_IDLE_TIMEOUT_MS: number;
export declare const SHELL_MAX_FAILURES: number;
export declare const SHELL_LOCKOUT_MS: number;

export type HeaderBag = Headers | Record<string, string | string[] | undefined>;
export type AccessResult = { allowed: boolean; reason: string };

export declare function isPrivateShellRequest(headers: HeaderBag, env?: Record<string, string | undefined>): AccessResult;
export declare function isSameOriginUpgrade(headers: HeaderBag, env?: Record<string, string | undefined>): AccessResult;
export declare function parseCookieHeader(cookieHeader: string | undefined | null, name: string): string | undefined;
export declare function isBackupModeEnv(env?: Record<string, string | undefined>): boolean;
export declare function isSecretRoomConfigured(env?: Record<string, string | undefined>): boolean;
export declare function shellPinConfigured(env?: Record<string, string | undefined>): boolean;
export declare function verifyPinHash(pin: string, stored: string | undefined): boolean;
export declare function validBoardSessionToken(tok: string | undefined | null, env?: Record<string, string | undefined>, nowMs?: number): boolean;
export declare function validWorkstationUnlockToken(tok: string | undefined | null, env?: Record<string, string | undefined>, nowMs?: number): boolean;
export declare function makeShellUnlockToken(nowMs?: number, env?: Record<string, string | undefined>): string;
export declare function validShellUnlockToken(tok: string | undefined | null, nowMs?: number, env?: Record<string, string | undefined>): boolean;
export declare function shellRateLimitState(key: string, nowMs?: number): { locked: boolean; retryAfterSec: number };
export declare function recordShellFailure(key: string, nowMs?: number): void;
export declare function recordShellSuccess(key: string): void;
export declare function resetShellRateLimits(): void;
export declare function shellClientKey(headers: HeaderBag): string;

export type ShellSessionEntry = { sessionKey: string; close: (reason?: string) => void };
export declare function registerShellSession(entry: ShellSessionEntry): () => void;
export declare function killShellSessionsFor(sessionKey: string, reason?: string): number;
export declare function killAllShellSessions(reason?: string): number;
export declare function activeShellSessionCount(): number;

export type PtySessionOptions = {
  cols?: number;
  rows?: number;
  idleTimeoutMs?: number;
  bridgeScript?: string;
  shellBin?: string;
  onData?: (text: string) => void;
  onExit?: (code: number) => void;
  onIdleTimeout?: () => void;
};
export type PtySessionHandle = {
  pid: number | undefined;
  writeInput: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: () => void;
  isClosed: () => boolean;
};
export declare function spawnPtySession(options?: PtySessionOptions): PtySessionHandle;
