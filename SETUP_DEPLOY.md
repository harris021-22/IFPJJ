# Guia de Implantação, Blaze e Integração Mercado Pago — IFPJJ

Este guia explica passo a passo como ativar o backend do IFPJJ no Firebase (**Plano Blaze sem surpresas de custo**) e como plugar as credenciais do **Mercado Pago** quando a conta estiver pronta — **sem alterar código**.

---

## 1. Ativando o Plano Blaze do Firebase (Custo Zero dentro da Cota Gratuita)

1. Acesse o [Console do Firebase](https://console.firebase.google.com/) e abra o projeto **`ifpjj-jiujitsu-rede`**.
2. No menu lateral inferior esquerdo, clique em **Fazer upgrade** (ao lado de *Spark*) e selecione o plano **Blaze (Pague conforme usar)**.
3. Vincule uma conta de faturamento do Google Cloud (cartão de crédito).
4. **Configure imediatamente um Alerta de Orçamento:**
   - Acesse [Google Cloud Billing -> Orçamentos e alertas](https://console.cloud.google.com/billing).
   - Crie um orçamento de **R$ 10,00** com alertas em **50% (R$ 5,00)**, **90%** e **100%**.
5. **Ative a limpeza automática de imagens de build (Artifact Registry):**
   - Após instalar as dependências e fazer o primeiro deploy das functions, rode no terminal:
     ```bash
     firebase functions:artifacts:setpolicy --days 1 --location southamerica-east1
     ```
   - Isso remove automaticamente imagens antigas de container após 1 dia, mantendo o armazenamento dentro dos **0,5 GiB gratuitos**.

---

## 2. Publicando Regras, Índices e Cloud Functions

1. Instale as dependências do backend em `functions/`:
   ```bash
   cd functions
   npm install
   cd ..
   ```
2. Publique as regras do Firestore e os índices compostos:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
3. Publique as Cloud Functions v2 (região `southamerica-east1`):
   ```bash
   firebase deploy --only functions
   ```

> **Observação:** Enquanto você ainda não tiver a conta do Mercado Pago, o sistema já funciona normalmente com:
> - Cadastro/edição de Planos pelo Admin e Desenvolvedor;
> - Baixas manuais em dinheiro (com prestação de contas para o Admin) e Bolsistas;
> - Bloqueio automático de check-in (dia 5 vencimento -> dia 15 carência -> dia 16 bloqueio).

---

## 3. Como Plugar o Mercado Pago (3 Passos Quando Criar a Conta)

Quando a conta **Mercado Pago** do Administrador estiver criada:

### Passo 1 — Salvar os 2 segredos no Firebase Secret Manager
No painel [Mercado Pago Developers -> Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie uma aplicação e copie:
- **Access Token** (`APP_USR-...` para produção ou `TEST-...` para testes);
- **Chave Secreta de Webhooks** (em *Webhooks -> Configurar notificações*).

Grave os segredos direto no Google Secret Manager (eles nunca ficam no código):
```bash
firebase functions:secrets:set MP_ACCESS_TOKEN
firebase functions:secrets:set MP_WEBHOOK_SECRET
```
Depois, republique as functions para carregar os novos segredos:
```bash
firebase deploy --only functions
```

### Passo 2 — Configurar a URL do Webhook no Mercado Pago
No painel de **Webhooks** do Mercado Pago, informe a URL oficial da função:
```text
https://southamerica-east1-ifpjj-jiujitsu-rede.cloudfunctions.net/mercadoPagoWebhook
```
Selecione os eventos:
- **Pagamentos (`payment`)**
- **Assinaturas (`subscription_preapproval`)**

### Passo 3 — Validar e Ligar no Painel do Admin
1. Acesse no aplicativo: **Financeiro -> Mercado Pago & Regras**.
2. Clique em **Testar Conexão Backend** para confirmar o e-mail da conta Mercado Pago e o Webhook Secret.
3. Clique em **Inicializar Ciclos dos Membros Ativos** (para definir vencimento dia 5 e acesso inicial até dia 15 em todos os membros atuais).
4. Marque **Gateway Mercado Pago conectado**, escolha o ambiente (**Produção** ou **Sandbox**), ative **Bloquear check-in automaticamente após o dia 15** e clique em **Salvar Regras Financeiras**.

---

## 4. Ativando Notificações Push (Pagamentos e Horários de Treino)

O app já conta com Service Worker unificado (`src/sw.ts`) e Cloud Functions agendadas para avisar sobre **pagamentos/bloqueio** (`paymentNotificationsCron`, diariamente às 09:00 BRT) e **horários de treino dos alunos cadastrados no polo** (`classScheduleNotificationsCron`, a cada 5 minutos).

### Passo 1 — Gerar a chave Web Push (VAPID) no Firebase
1. No [Console do Firebase](https://console.firebase.google.com/), abra **Configurações do projeto** (ícone de engrenagem) > aba **Cloud Messaging**.
2. Em **Configuração da Web**, clique em **Gerar par de chaves** na seção **Certificados Push da Web**.
3. Copie a chave pública gerada.

### Passo 2 — Configurar a variável `VITE_FIREBASE_VAPID_KEY`
1. No `.env` local (e nas Environment Variables da Vercel, se o frontend estiver hospedado lá), preencha:
   ```env
   VITE_FIREBASE_VAPID_KEY=SUA_CHAVE_PUBLICA_VAPID
   ```

### Passo 3 — Publicar regras, índices, Functions e rebuild do frontend
1. Atualize regras, índices e Cloud Functions no Firebase:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```
2. Gere o novo build de produção do PWA (`npm run build`) e publique o frontend (Firebase Hosting ou Vercel).
3. No app, cada usuário pode clicar em **Ativar** no banner superior ou gerenciar as preferências em **Meu Perfil > Notificações Push** (inclusive disparar uma notificação de teste).

> **Observação para iPhone/iPad (iOS 16.4+):** o Safari só libera Web Push quando o usuário instala o PWA na Tela de Início (**Compartilhar > Adicionar à Tela de Início**) e abre o app pelo ícone instalado.

