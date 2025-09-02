const fastify = require('fastify')({ logger: true });
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');

// ===================================================================================
// ESTADO GLOBAL DA APLICAÇÃO
// ===================================================================================
// Vamos manter a conexão do WhatsApp (sock) e o status em variáveis globais
// para que possam ser acessadas por diferentes rotas.
let sock;
let connectionStatus = 'disconnected'; // disconnected | connecting | connected

// ===================================================================================
// LÓGICA DO WHATSAPP (Adaptada para a API)
// ===================================================================================

/**
 * Conecta ao WhatsApp. Esta função agora retorna uma Promise
 * que resolve com o QR code ou com uma mensagem de status.
 */
async function connectToWhatsApp() {
    // Impede múltiplas tentativas de conexão simultâneas
    if (connectionStatus === 'connecting' || connectionStatus === 'connected') {
        return { status: 'error', message: `Status da conexão já é '${connectionStatus}'.` };
    }
    connectionStatus = 'connecting';

    const { state, saveCreds } = await useMultiFileAuthState('baileys_auth_info');

    sock = makeWASocket({
        auth: state,
    });

    // Salva as credenciais sempre que forem atualizadas
    sock.ev.on('creds.update', saveCreds);

    // Retorna uma Promise que será resolvida com o QR code
    return new Promise((resolve, reject) => {
        sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                console.log("QR Code gerado. Enviando para o cliente.");
                // Resolve a Promise com o string do QR code
                resolve({ status: 'qr', qr });
            }

            if (connection === 'close') {
                connectionStatus = 'disconnected';
                const shouldReconnect = (lastDisconnect.error)?.output?.statusCode !== DisconnectReason.loggedOut;
                console.log('Conexão fechada. Motivo:', lastDisconnect.error, '. Reconectando:', shouldReconnect);
                if (shouldReconnect) {
                    connectToWhatsApp();
                }
            } else if (connection === 'open') {
                connectionStatus = 'connected';
                console.log('====================================================');
                console.log('[SUCESSO] Cliente PRONTO!');
                console.log('====================================================');
                // Não inicia os disparos aqui, apenas confirma a conexão.
                // A Promise pode ser resolvida com uma mensagem de sucesso se não houver QR.
                resolve({ status: 'connected', message: 'Cliente já está conectado.' });
            }
        });
    });
}

// ===================================================================================
// ROTAS DA API
// ===================================================================================

fastify.get('/get-qr-code', async (request, reply) => {
    try {
        const result = await connectToWhatsApp();
        
        if (result.status === 'qr') {
            // Imprime o QR no terminal do backend para depuração
            qrcode.generate(result.qr, { small: true });
            // Envia o string do QR para o frontend
            reply.send({ qrCode: result.qr });
        } else {
            // Envia outras mensagens de status (ex: "já conectado")
            reply.send({ message: result.message });
        }
    } catch (error) {
        fastify.log.error(error);
        reply.status(500).send({ error: 'Falha ao conectar com o WhatsApp' });
    }
});

// Futuramente, você pode criar uma rota para enviar mensagens. Exemplo:
// fastify.post('/send-message', async (request, reply) => { ... });

// ===================================================================================
// INICIALIZAÇÃO DO SERVIDOR
// ===================================================================================

const start = async () => {
    try {
        await fastify.listen({ port: 3000 });
        console.log('Servidor backend rodando em http://localhost:3000');
    } catch (err) {
        fastify.log.error(err);
        process.exit(1);
    }
};

start();