import { ZodType } from 'zod';

export const passwordSchema: ZodType<string>;
export function isValidPassword(password: unknown): password is string;
export function hashPassword(password: string): Promise<string>;
export function verifyPassword(password: string, passwordHash: string): Promise<boolean>;
