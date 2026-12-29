export function salesReturnUrl(value: string | null | undefined): string {
  return value && value.length <= 2048 && /^\/(?:sales|clients\/view\/[a-zA-Z0-9-]+)(?:\?[^#]*)?$/.test(value) && !/[\r\n\\]/.test(value)
    ? value : '/sales';
}
