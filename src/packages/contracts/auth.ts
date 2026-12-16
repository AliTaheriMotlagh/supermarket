import { z } from 'zod';
import { id, optionalId, requiredText } from './common.ts';
import { ALL_PERMISSIONS, type Permission } from './permissions.ts';

export const LoginInput = z.object({
  username: requiredText('نام کاربری'),
  password: z.string().min(1, 'رمز عبور الزامی است'),
  /** Stay signed in on this device for 30 days (renewed while used); otherwise until the browser closes. */
  remember: z.boolean().default(true),
});

export const ChangePasswordInput = z.object({
  current: z.string().min(1, 'رمز فعلی الزامی است'),
  next: z.string().min(6, 'رمز جدید باید حداقل ۶ نویسه باشد'),
});

export const UserInput = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'نام کاربری حداقل ۳ نویسه')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'نام کاربری فقط حروف انگلیسی و عدد'),
  fullName: requiredText('نام و نام خانوادگی'),
  roleId: id,
  partyId: optionalId,
  isActive: z.boolean().default(true),
  password: z.string().min(6, 'رمز عبور حداقل ۶ نویسه').optional(),
});

export const RoleInput = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .regex(/^[a-z0-9_]+$/, 'کد نقش فقط حروف کوچک انگلیسی'),
  name: requiredText('نام نقش'),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])),
});

export type Me = {
  id: number;
  username: string;
  fullName: string;
  role: { code: string; name: string };
  permissions: Permission[];
  /** Party record of a visitor user (their customers and commission hang off it). */
  partyId: number | null;
};

export type User = {
  id: number;
  username: string;
  fullName: string;
  roleId: number;
  roleName: string;
  partyId: number | null;
  isActive: boolean;
  lastLoginAt: string | null;
};

export type Role = { id: number; code: string; name: string; permissions: Permission[]; isSystem: boolean };

export type AuditEntry = {
  id: number;
  at: string;
  userName: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  data: unknown;
};
