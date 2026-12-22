// Command guide shown in the pane (KOMUTLAR) and by /armada. Pure data + text, no engine access.

export type HelpGroup = 'Armada' | 'Modlar' | 'Oturum'

export type HelpItem = {
  /** What the person types; also what a pane press puts in the prompt box. */
  command: string
  /** When to reach for it, one short line. */
  when: string
  group: HelpGroup
  /** Text placed in the prompt box on press; absent = a key/gesture, not typeable. */
  fill?: string
}

/** One loaded slash command, as `$.command.list()` gives it. */
export type CommandEntry = {
  name: string
  description: string
  source: 'builtin' | 'plugin' | 'user' | 'mcp'
  plugin?: string
}

const SELF_PLUGIN = 'armada'

export const HELP_FLOW = 'aç → /hub → iş → /devir → /clear'

export const HELP_ITEMS: readonly HelpItem[] = [
  { group: 'Armada', command: '/armada', when: 'bu rehber (metin)', fill: '/armada' },
  { group: 'Armada', command: '/hub', when: 'kotalar + projeler özeti', fill: '/hub' },
  { group: 'Armada', command: '/devir', when: 'oturum sonu: docs/DEVIR.md notu (iş konuşulduysa)', fill: '/devir' },
  { group: 'Armada', command: '/oneriler', when: 'alışkanlıktan çıkan öneriler + sayaçlar, sıfır token', fill: '/oneriler' },
  { group: 'Armada', command: '/tempo', when: 'tempo/FREN kuralını aç-kapa (hub satırında da düğme)', fill: '/tempo' },
  { group: 'Armada', command: '/denetim', when: 'haftalık/aylık rapor: araç/ürün dengesi, ders tekrarı, bakım, sıfır token', fill: '/denetim' },
  { group: 'Armada', command: '/kontrol', when: 'hafıza sağlık taraması, sıfır token · -Strict', fill: '/kontrol' },
  { group: 'Armada', command: '/temizlik', when: 'kontrol uyarılarını düzelt, pivot, arşivle', fill: '/temizlik' },
  { group: 'Armada', command: '/ogren <kaynak>', when: 'kanal/liste/koleksiyondan dakika atıflı playbook skill üret', fill: '/ogren ' },
  { group: 'Armada', command: '/insta-kayit', when: 'Instagram koleksiyonunu tara · bu hafta ne kaydettim', fill: '/insta-kayit ' },
  { group: 'Armada', command: '/kur <yön>', when: 'yeni repoya hafıza kur (repo başına bir kez)', fill: '/kur ' },
  { group: 'Oturum', command: '/clear', when: 'görev bitti → yeni görev, temiz bağlam', fill: '/clear' },
  { group: 'Oturum', command: '/context', when: 'büyük iş öncesi bağlamı gör', fill: '/context' },
  { group: 'Oturum', command: '/btw <soru>', when: 'araçsız ucuz soru, geçmişe dokunmaz', fill: '/btw ' },
  { group: 'Oturum', command: '/effort high', when: 'zor tek iş; sonra /effort medium', fill: '/effort high' },
  { group: 'Oturum', command: '/compact <korunacak>', when: 'yalnız iş aynı bağlamda sürmek zorundaysa', fill: '/compact ' },
  { group: 'Oturum', command: 'Esc Esc', when: 'yanlış çıktı: geri sar, prompt\'u düzelt' },
  { group: 'Oturum', command: '!komut', when: 'hızlı shell çıktısı (model turu yok)' },
]

export const HELP_GROUPS: readonly HelpGroup[] = ['Armada', 'Modlar', 'Oturum']

const commandName = (i: HelpItem): string => i.command.replace(/^\//, '').split(' ')[0] ?? ''
const OWN_NAMES: ReadonlySet<string> = new Set(HELP_ITEMS.map(commandName))

/**
 * The other mods' slash commands, each with the description it registered.
 * Namespaced (`plugin:cmd`) commands are marketplace plugins and skills, not mods.
 */
export function modHelpItems(commands: readonly CommandEntry[]): HelpItem[] {
  return commands
    .filter(c => c.source === 'plugin' && c.plugin !== SELF_PLUGIN && !c.name.includes(':') && !OWN_NAMES.has(c.name))
    .map(c => ({ group: 'Modlar' as const, command: `/${c.name}`, when: c.description.trim() || c.plugin || 'mod komutu', fill: `/${c.name}` }))
    .sort((a, b) => a.command.localeCompare(b.command))
}

/** The whole guide: fixed Armada and Oturum rows around the mods loaded now. */
export function helpItems(commands: readonly CommandEntry[]): HelpItem[] {
  const mods = modHelpItems(commands)
  return HELP_GROUPS.flatMap(group => (group === 'Modlar' ? mods : HELP_ITEMS.filter(i => i.group === group)))
}

/** Markdown cheat-sheet for /armada. */
export function helpText(items: readonly HelpItem[]): string {
  const sections = HELP_GROUPS.flatMap(group => {
    const rows = items.filter(i => i.group === group).map(i => `- \`${i.command}\` — ${i.when}`)
    return rows.length ? [`### ${group}`, ...rows, ''] : []
  })
  return [`**Günlük akış:** ${HELP_FLOW}`, '', ...sections, 'Panelde **? Komutlar** (kısayol `k`) bu listeyi açıp kapar; satıra basınca komut kutuya yazılır.'].join('\n')
}

// --- /kontrol + /kur argument handling

export const KONTROL_FLAGS = ['-Strict', '-Kapi'] as const
export const YON_MAX_CHARS = 200

/** Whitelisted hafiza.ps1 switches (case-insensitive) and anything refused. */
export function parseKontrolArgs(args: string): { flags: string[]; rejected: string[] } {
  const words = args.split(/\s+/).filter(Boolean)
  const match = (w: string) => KONTROL_FLAGS.find(f => f.toLowerCase() === w.toLowerCase())
  const flags = [...new Set(words.map(match).filter((f): f is (typeof KONTROL_FLAGS)[number] => Boolean(f)))]
  return { flags, rejected: words.filter(w => !match(w)) }
}

/** One-line project direction for `kur -Yon`, or null when empty. Quotes and newlines dropped. */
export function parseYon(args: string): string | null {
  const yon = args.replace(/[\r\n"`]+/g, ' ').replace(/\s+/g, ' ').trim()
  return yon ? yon.slice(0, YON_MAX_CHARS) : null
}
