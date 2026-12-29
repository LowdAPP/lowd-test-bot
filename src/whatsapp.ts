// Ligação por WhatsApp Web (Baileys, não oficial).
import makeWASocket, { DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, generateMessageIDV2, jidNormalizedUser, normalizeMessageContent, useMultiFileAuthState, type WASocket } from '@whiskeysockets/baileys';
import { MAX_SECONDS } from './audio.ts';
import type { Reply } from './format.ts';
import { Groups } from './groups.ts';
import { People } from './people.ts';
import type { Incoming } from './reply.ts';

export type State = 'a ligar' | 'à espera do QR' | 'grupo não encontrado' | 'pronto' | 'parado';
const silent: any = { level: 'silent', trace() {}, debug() {}, info() {}, warn() {}, error() {}, child: () => silent };

export class WhatsApp {
  state: State = 'a ligar';
  qr: string | null = null;
  private socket: WASocket | null = null;
  private groupId: string | null = null;
  private sent = new Set<string>();
  private retries = 0;
  private options: { sessionDir: string; groupName: string; people: People; ownerId: string; transcribe: (audio: Buffer) => Promise<string>; onMessage: (message: Incoming) => Promise<Reply | null> };

  constructor(options: { sessionDir: string; groupName: string; people: People; ownerId: string; transcribe: (audio: Buffer) => Promise<string>; onMessage: (message: Incoming) => Promise<Reply | null> }) { this.options = options; }

  private set(state: State, detail = '') {
    this.state = state;
    console.log(new Date().toISOString(), state, detail);
  }

  async connect() {
    const { state, saveCreds } = await useMultiFileAuthState(this.options.sessionDir);
    const { version } = await fetchLatestBaileysVersion();
    const socket = makeWASocket({ auth: state, version, logger: silent, browser: ['Bot de testes', 'Chrome', '1.0'], syncFullHistory: false, markOnlineOnConnect: false });
    this.socket = socket;
    const groups = new Groups(this.options.groupName);
    let listed = false;
    socket.ev.on('creds.update', saveCreds);

    socket.ev.on('connection.update', async update => {
      if (update.qr) { this.qr = update.qr; this.set('à espera do QR'); }
      if (update.connection === 'open') {
        this.qr = null;
        this.retries = 0;
        // Único pedido da lista por ligação; a partir daqui bastam os eventos.
        try { groups.merge(Object.values(await socket.groupFetchAllParticipating())); }
        catch (error) { console.error('falha ao pedir a lista de grupos', String(error)); }
        listed = true;
        this.choose(groups);
      }
      if (update.connection === 'close') {
        this.qr = null;
        this.groupId = null;
        const code = (update.lastDisconnect?.error as any)?.output?.statusCode;
        // Sessão terminada no telemóvel, aberta noutro lado ou conta bloqueada: insistir só piora.
        if ([DisconnectReason.loggedOut, DisconnectReason.connectionReplaced, DisconnectReason.forbidden].includes(code)) return this.set('parado', `código ${code}`);
        const wait = code === DisconnectReason.restartRequired ? 0 : Math.min(60_000, 2_000 * 2 ** this.retries++);
        this.set('a ligar', `código ${code}, nova tentativa em ${wait / 1000}s`);
        setTimeout(() => this.connect().catch(error => this.set('parado', String(error))), wait);
      }
    });

    // Grupo criado, renomeado ou a que o número foi adicionado depois de ligar.
    const changed = (updates: Parameters<Groups['merge']>[0]) => {
      groups.merge(updates);
      if (listed && this.socket === socket && groups.id !== this.groupId) this.choose(groups);
    };
    socket.ev.on('groups.upsert', added => { console.log('adicionado a:', added.map(group => group.subject).join(', ')); changed(added); });
    socket.ev.on('groups.update', changed);

    socket.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const message of messages) {
        const id = message.key.id;
        const chat = message.key.remoteJid;
        const isOwner = (...ids: (string | null | undefined)[]) => ids.some(jid => jid && this.options.ownerId && jidNormalizedUser(jid) === this.options.ownerId);
        // Só o grupo de testes e a conversa privada com o dono; tudo o resto nem é lido. As mensagens do próprio bot não contam.
        const isPrivate = !message.key.fromMe && isOwner(chat, message.key.remoteJidAlt);
        if (!id || !chat || this.sent.has(id) || !(isPrivate || (this.groupId && chat === this.groupId))) continue;
        // O WhatsApp não dá os nomes dos membros: aprendem-se quando cada um escreve no grupo.
        if (!isPrivate && !message.key.fromMe && message.key.participant && message.pushName) this.options.people.learn(message.key.participant, message.pushName);
        const content = normalizeMessageContent(message.message);
        const media = content?.imageMessage ?? content?.videoMessage;
        let text = content?.conversation || content?.extendedTextMessage?.text || media?.caption;
        // Áudio só do dono, em privado. O dos outros nem é descarregado.
        const voice = Boolean(isPrivate && content?.audioMessage);
        if (voice) {
          try {
            if ((content!.audioMessage!.seconds ?? 0) > MAX_SECONDS) { await this.send(`🎙️ Áudio demasiado longo: o máximo são ${MAX_SECONDS / 60} minutos.`, message, undefined, chat); continue; }
            text = await this.options.transcribe(await downloadMediaMessage(message, 'buffer', {}, { logger: silent, reuploadRequest: socket.updateMediaMessage }));
            if (!text) { await this.send('🎙️ Não percebi o áudio. Podes repetir ou escrever?', message, undefined, chat); continue; }
          } catch (error) {
            console.error('falha no áudio', String(error));
            await this.send('🎙️ Não consegui ouvir o áudio. Podes escrever?', message, undefined, chat).catch(() => {});
            continue;
          }
        }
        if (!text) continue;
        const me = [socket.user?.id, socket.user?.lid].filter(Boolean).map(jid => jidNormalizedUser(jid!));
        const mentioned = (content?.extendedTextMessage?.contextInfo ?? media?.contextInfo)?.mentionedJid?.some(jid => me.includes(jidNormalizedUser(jid))) ?? false;
        try {
          const reply = await this.options.onMessage({ id, chat, voice, text, author: message.pushName ?? 'desconhecido', mentioned: mentioned || isPrivate, isPrivate, owner: isPrivate || (!message.key.fromMe && isOwner(message.key.participant, message.key.participantAlt)), attachment: Boolean(media) });
          if (reply) {
            // Imagem e texto na mesma mensagem; se a legenda não couber, o texto vai a seguir.
            const caption = reply.text.length <= 1000;
            if (reply.image) await this.send(caption ? reply.text : '', message, undefined, chat, reply.image);
            if (!reply.image || !caption) await this.send(reply.text, reply.image ? undefined : message, undefined, chat);
          }
        } catch (error) { console.error('falha ao responder', error); }
      }
    });
  }

  private choose(groups: Groups) {
    this.groupId = groups.id;
    if (this.groupId) return this.set('pronto');
    this.set('grupo não encontrado', `"${this.options.groupName}": ${groups.matches().length} encontrado(s). Parecidos ou recentes: ${groups.hints().join(' | ') || 'nenhum'}`);
  }

  // `mention` é um nome; devolve false quando ainda não se sabe quem é, e a mensagem sai com o nome sem marcação.
  async announce(text: string, mention: string): Promise<boolean> {
    const id = this.options.people.find(mention);
    await this.send(`${text}\n${id ? `@${id.split('@')[0]}` : mention}, podes testar?`, undefined, id ? [id] : undefined);
    return Boolean(id);
  }

  // Resposta que chega minutos depois: se a ligação tiver caído, espera que volte.
  async deliver(chat: string, reply: Reply) {
    for (let attempt = 1; ; attempt++) {
      try {
        const caption = reply.text.length <= 1000;
        if (reply.image) await this.send(caption ? reply.text : '', undefined, undefined, chat, reply.image);
        if (!reply.image || !caption) await this.send(reply.text, undefined, undefined, chat);
        return;
      } catch (error) {
        if (attempt === 5) throw error;
        await new Promise(resolve => setTimeout(resolve, 15_000));
      }
    }
  }

  async send(text: string, quoted?: any, mentions?: string[], to = this.groupId, image?: Buffer) {
    if (!this.socket || !to) throw new Error(`Não dá para enviar: ${this.state}`);
    const messageId = generateMessageIDV2(this.socket.user?.id);
    this.sent.add(messageId);
    await this.socket.sendMessage(to, { ...(image ? { image, caption: text, mimetype: 'image/png' } : { text }), ...(mentions && { mentions }) }, { messageId, ...(quoted && { quoted }) });
  }
}
