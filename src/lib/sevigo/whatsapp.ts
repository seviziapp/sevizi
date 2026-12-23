// Opens WhatsApp with a message ready to send. Nothing is sent by the app: the
// seller sees the message and presses Send themselves.
import { Linking, Platform } from 'react-native';
import { reportError } from '../reportError';

/** Local Togolese numbers (8 digits) get their country code; others are kept as typed. */
export function whatsappNumber(phone?: string | null): string {
  const digits = (phone ?? '').replace(/\D/g, '').replace(/^00/, '');
  return digits.length === 8 ? `228${digits}` : digits.length > 8 ? digits : '';
}

/** Without a usable number, WhatsApp asks which contact to send it to. */
export function openWhatsApp(phone: string | null | undefined, message = ''): void {
  const url = `https://wa.me/${whatsappNumber(phone)}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
  if (Platform.OS === 'web') window.open(url, '_blank', 'noopener');
  else Linking.openURL(url).catch(reportError);
}
