// Diez dígitos nacionales. Característica de 2 a 4 dígitos y abonado de 8 a 6.
const argentina = /^(?:\+?549?|0)?(?:11\d{2}|[23]\d{3})\d{6}$/

export const whatsappHint = "Ingresá el WhatsApp con característica y 10 dígitos nacionales, por ejemplo 387 123 4567. Podés agregar +54 o +549."

export function validWhatsApp(raw: string) {
  const value = raw.trim()
  return value.length <= 32 && /^\+?[\d ().-]+$/.test(value) &&
    argentina.test(value.replace(/[ ().-]/g, ""))
}
