// Sèvi Go — send and print an invoice or a till receipt. Same block on the
// invoice screen, right after a sale, and in the sales history.
// A4 and 80 mm open the browser's print dialog, so they work with any printer
// installed on the computer; they're web-only. The USB thermal printer is only
// for accounts with the flag. Sending works on every platform.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, Share } from 'react-native';
import { FileText, Receipt, Printer, Mail, Share2, Copy, MessageCircle } from 'lucide-react-native';
import { colors, text, spacing } from '../theme/tokens';
import { Button } from './Button';
import { Choice, MiniButton, TextField, type } from './sevigo/kit';
import {
  documentHtml, documentText, documentMailto, openMailto, printHtmlDocument, SevigoDocument,
} from '../lib/sevigo/document';
import { openWhatsApp } from '../lib/sevigo/whatsapp';
import { printDocument, getPaperCols, setPaperCols, PaperCols } from '../lib/escpos';
import { fetchThermalAccess } from '../lib/sevigo/thermal';
import { reportError } from '../lib/reportError';
import { tr } from '../i18n';

export function DocumentActions({ doc, onSent, reminder }: {
  doc: SevigoDocument;
  /** The document was handed to WhatsApp, the mail app or another app. */
  onSent?: () => void;
  /** First lines of a late payment reminder, before the document itself. */
  reminder?: string;
}) {
  const isWeb = Platform.OS === 'web';
  const [thermal, setThermal] = useState(false);
  const [cols, setCols] = useState<PaperCols>(48);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState(doc.client?.email ?? '');
  const message = [reminder, documentText(doc)].filter(Boolean).join('\n\n');

  useEffect(() => {
    fetchThermalAccess().then(ok => { setThermal(ok); if (ok) setCols(getPaperCols()); }).catch(reportError);
  }, []);
  useEffect(() => { setEmail(doc.client?.email ?? ''); setMsg(null); }, [doc.number, doc.client?.email]);

  function printWeb(format: 'a4' | 'receipt') {
    setMsg(null);
    if (!printHtmlDocument(documentHtml(doc, format))) {
      setMsg({ ok: false, t: tr("Le navigateur a bloqué la fenêtre d'impression. Autorisez les pop-ups pour ce site.") });
    }
  }

  async function printUsb() {
    setMsg(null); setBusy(true);
    try { setPaperCols(cols); await printDocument(doc); setMsg({ ok: true, t: tr("Ticket envoyé à l'imprimante.") }); }
    catch (e: any) { setMsg({ ok: false, t: e?.message ?? tr("Échec de l'impression.") }); }
    finally { setBusy(false); }
  }

  function sendWhatsApp() {
    openWhatsApp(doc.client?.phone, message);
    onSent?.();
  }

  function sendEmail() {
    const to = email.trim();
    if (!to.includes('@')) { setEmailOpen(true); setMsg({ ok: false, t: tr("Saisissez l'adresse e-mail du client.") }); return; }
    openMailto(documentMailto(doc, to));
    setEmailOpen(false); setMsg({ ok: true, t: tr('Votre application e-mail va s’ouvrir avec le message prêt à envoyer.') });
    onSent?.();
  }

  async function shareOrCopy() {
    try {
      if (isWeb) { await navigator.clipboard.writeText(message); setMsg({ ok: true, t: tr('Copié dans le presse-papiers.') }); return; }
      const result = await Share.share({ message });
      if (result.action === Share.sharedAction) onSent?.();
    } catch (e) { reportError(e); setMsg({ ok: false, t: tr('Le partage n’a pas fonctionné. Réessayez.') }); }
  }

  return (
    <View style={styles.wrap}>
      <Button label={reminder ? tr('Relancer sur WhatsApp') : tr('Envoyer sur WhatsApp')} icon={<MessageCircle size={19} color={colors.vertDark} />} variant="secondary" onPress={sendWhatsApp} />
      <View style={styles.row}>
        <MiniButton style={styles.half} icon={Mail} label={tr('E-mail')} onPress={() => (doc.client?.email || emailOpen ? sendEmail() : setEmailOpen(true))} />
        <MiniButton style={styles.half} icon={isWeb ? Copy : Share2} label={isWeb ? tr('Copier') : tr('Partager')} onPress={shareOrCopy} />
      </View>
      {emailOpen && (
        <View style={styles.emailRow}>
          <TextField fieldStyle={{ flex: 1, minWidth: 0 }} label={tr('E-mail du client')} placeholder="client@exemple.tg" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onSubmitEditing={sendEmail} />
          <Pressable accessibilityRole="button" style={styles.send} onPress={sendEmail}><Text style={[type.field, { color: colors.white }]}>{tr('Envoyer')}</Text></Pressable>
        </View>
      )}

      {isWeb && (
        <View style={styles.row}>
          <MiniButton style={styles.half} icon={FileText} label={tr('Imprimer A4')} onPress={() => printWeb('a4')} />
          <MiniButton style={styles.half} icon={Receipt} label={tr('Ticket 80 mm')} onPress={() => printWeb('receipt')} />
        </View>
      )}
      {thermal && (
        <>
          <MiniButton icon={Printer} label={busy ? tr('Impression…') : tr('Imprimante thermique (USB)')} onPress={printUsb} disabled={busy} />
          <Choice label={tr('Papier thermique')} layout="fill" value={cols} onChange={setCols} options={[{ key: 32, label: tr('Papier 58 mm') }, { key: 48, label: tr('Papier 80 mm') }]} />
        </>
      )}
      {!!msg && <Text accessibilityLiveRegion="polite" style={[text.small, { color: msg.ok ? colors.vertDark : colors.terreDark }]}>{msg.t}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  half: { flexGrow: 1, flexBasis: 120 },
  emailRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  send: { height: 48, paddingHorizontal: spacing.lg, borderRadius: 12, backgroundColor: colors.vertDark, alignItems: 'center', justifyContent: 'center' },
});
