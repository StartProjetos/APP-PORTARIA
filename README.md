# Portaria integrada - Minalba, Filial Belém

App web (instalável no celular) para registrar entrada e saída de pessoas, fornecedores e veículos,
com alertas para SESMT e supervisões, histórico e relatórios em PDF (diário, semanal e mensal).

- Hospedagem: Firebase Hosting
- Login por perfil: Firebase Authentication (e-mail/senha)
- Dados: Cloud Firestore (fotos dos documentos reduzidas, guardadas no próprio Firestore)
- Plano gratuito (Spark) é suficiente. Não precisa de cartão.

## Perfis e permissões

| Perfil (usuário)       | E-mail da conta                     | Pode                                                  |
|------------------------|-------------------------------------|-------------------------------------------------------|
| Portaria (vigilante)   | portaria@minalba-belem.app          | Registrar entrada e saída; consultar todas as telas   |
| SESMT                  | sesmt@minalba-belem.app             | Consultar tudo (inclui validade das integrações)      |
| Supervisão industrial  | industrial@minalba-belem.app        | Consultar tudo                                        |
| Supervisão comercial   | comercial@minalba-belem.app         | Consultar tudo                                        |
| Supervisão de logística| logistica@minalba-belem.app         | Consultar tudo                                        |

Essas regras são aplicadas no servidor (`firestore.rules`), não só na tela.
Os e-mails acima são só "nomes de usuário": não precisam existir de verdade.

## Passo a passo

### 1. Criar o projeto no Firebase
1. Acesse https://console.firebase.google.com e crie um projeto (pode desativar o Google Analytics).
2. **Authentication > Vamos começar > Método de login > E-mail/senha > Ativar**.
3. **Authentication > Usuários > Adicionar usuário**: crie as 5 contas da tabela acima, cada uma com uma senha inicial.
   Cada perfil pode trocar a própria senha depois, no botão "Alterar senha" do app.
   Crie as 5 contas antes de divulgar o endereço do app.
4. **Firestore Database > Criar banco de dados**: modo produção, região `southamerica-east1` (São Paulo).
5. **Configurações do projeto (engrenagem) > Seus apps > Web (</>)**: registre um app e copie a configuração.

### 2. Configurar este projeto
```bash
npm install
cp .env.example .env      # preencha com os 4 valores copiados do Firebase
```
Edite `.firebaserc` e troque `SEU-PROJETO-AQUI` pelo ID do projeto.

### 3. Publicar
```bash
npm install -g firebase-tools
firebase login
npm run deploy            # gera o app e publica o site + as regras do Firestore
```
O endereço fica `https://SEU-PROJETO.web.app`. No celular, abra o endereço e use
"Adicionar à tela inicial" para instalar como aplicativo.

### 4. Testar antes de usar de verdade
1. Entre como **Portaria** e registre uma entrada (com foto) e dê a baixa.
2. Entre como **SESMT** (em outro navegador ou depois de "Sair"): o registro e o alerta aparecem, e o formulário fica inoperante.
3. Gere um relatório PDF na aba Relatórios.
As regras do Firestore não foram testadas contra o servidor real. Se algo for recusado,
veja **Firestore > Regras > Playground** ou me envie a mensagem de erro.

### 5. GitHub
```bash
git init
git add .
git commit -m "Portaria integrada Minalba Belém"
git branch -M main
git remote add origin https://github.com/SEU-USUARIO/SEU-REPOSITORIO.git
git push -u origin main
```
(O arquivo `.env` não vai para o GitHub. Para publicar automaticamente a cada alteração, rode `firebase init hosting:github`.)

## Desenvolvimento local
```bash
npm run dev
```

## Observações
- **Integração SSMA**: validade de 6 meses, exigida de terceirizado eventual, fornecedor e cliente. Vencida ou ausente, a entrada é bloqueada na tela e recusada pelo servidor.
- **Fotos de RG/CNH** são dados pessoais (LGPD). Hoje todos os perfis veem a foto. Para limitar a SESMT e portaria, veja o comentário em `firestore.rules`.
- **Esqueceu a senha de um perfil?** Firebase Console > Authentication > Usuários > menu da conta > Redefinir senha.
- **Alertas**: aparecem na hora para quem estiver com o app aberto. Notificação com o app fechado exige o plano Blaze e uma função no servidor (não incluída).
- **Horário**: tudo usa o horário de Belém (UTC-3).
- `test/fake-firebase.js` é um banco em memória usado só nos testes locais (`FAKE_BACKEND=1 npx vite build`).
