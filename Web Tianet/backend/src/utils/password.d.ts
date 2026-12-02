export function isValidPassword(password: unknown): password is string;
export function hashPassword(password: string): Promise<string>;
export function verifyPassword(password: string, passwordHash: string): Promise<boolean>;
