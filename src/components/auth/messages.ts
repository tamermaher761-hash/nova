/** Better Auth error codes → what the person reads (Arabic; the screens pass it through t()). */
export function authMessage(code: string | undefined, status?: number): string {
  if (status === 429 && code !== "TOO_MANY_ATTEMPTS") return "محاولات كثيرة. انتظر شوي وحاول مرة ثانية.";
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "البريد الإلكتروني أو كلمة المرور غير صحيحة.";
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "يوجد حساب بهذا البريد. سجّل الدخول بدلًا من ذلك.";
    case "PASSWORD_TOO_SHORT":
      return "كلمة المرور قصيرة جدًا.";
    case "PASSWORD_TOO_LONG":
      return "كلمة المرور طويلة جدًا.";
    case "INVALID_PASSWORD":
      return "كلمة المرور الحالية غير صحيحة.";
    case "EMAIL_NOT_VERIFIED":
      return "لازم تأكّد بريدك أول.";
    case "INVALID_OTP":
    case "INVALID_CODE":
      return "الرمز غير صحيح.";
    case "OTP_EXPIRED":
    case "OTP_HAS_EXPIRED":
      return "انتهت صلاحية الرمز. اطلب رمز جديد.";
    case "TOO_MANY_ATTEMPTS":
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return "محاولات كثيرة غلط. اطلب رمز جديد.";
    case "ACCOUNT_TEMPORARILY_LOCKED":
      return "محاولات كثيرة غلط. جرّب بعد شوي.";
    case "INVALID_BACKUP_CODE":
      return "رمز الاحتياط غير صحيح.";
    case "USER_NOT_FOUND":
      return "ما لقينا حساب بهالبريد.";
    default:
      return "صار خطأ غير متوقع. حاول مرة ثانية.";
  }
}
