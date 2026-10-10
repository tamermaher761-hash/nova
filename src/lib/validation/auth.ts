import { z } from "zod";

// Shared by the forms (instant feedback). Better Auth re-validates on the server.
export const SignInSchema = z.object({
  email: z.email("البريد الإلكتروني غير صحيح").trim().toLowerCase(),
  password: z.string().min(1, "أدخل كلمة المرور"),
});

export const SignUpSchema = z.object({
  name: z.string().trim().min(2, "الاسم قصير جدًا").max(80, "الاسم طويل جدًا"),
  email: z.email("البريد الإلكتروني غير صحيح").trim().toLowerCase(),
  password: z.string().min(8, "كلمة المرور 8 أحرف على الأقل").max(128, "كلمة المرور طويلة جدًا"),
});
