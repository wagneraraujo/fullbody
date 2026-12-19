# Full Body Casa — PWA de Treino & Boxe

PWA leve, **100% offline** e instalável no Android e iPhone, sem dependências externas ou CDNs.

## O que tem no app
- **Treino A / B / Boxe** com ilustrações SVG, dicas de execução e anotações pessoais por exercício.
- **Sugestão automática A/B** baseada no seu último treino registrado.
- **Registro de carga (kg) e repetições** com memória da última sessão (*"Última: 40 kg × 12"*).
- **Cronômetro preciso (sem drift ao bloquear a tela)**:
  - Descanso rápido (`30s`, `45s`, `60s`, `90s`, `2min`) + início automático opcional ao marcar a série.
  - Rounds de boxe configuráveis (rounds, tempo de luta e descanso) com **gongo realista** (Web Audio API) e vibração.
  - Pílula flutuante quando você rola para baixo com o cronômetro ativo.
- **Tela sempre ligada** (Screen Wake Lock API) para não apagar durante o treino.
- **Histórico, sequência semanal e mapa de consistência (12 semanas)**.
- **Editor completo de exercícios e séries**: crie novos exercícios, edite nome/equipamento/séries/reps/descanso/ícone, reordene (`↑`/`↓`), exclua ou restaure a ficha padrão.
- **Gráfico de evolução de carga por exercício** (SVG inline, zero libs): acompanhe carga atual, recorde pessoal (PR) e evolução em kg na aba Histórico.
- **Backup local em JSON** (exportar e importar com validação, incluindo ficha customizada e histórico de cargas) + migração automática do `localStorage` da versão anterior (`fb_casa_*_v1`).
- **PWA real**: `manifest.webmanifest`, ícones PNG `192`/`512` + `maskable` + `apple-touch-icon`, Service Worker offline e botão de instalação nativa (`beforeinstallprompt`).

## Como testar localmente
Os navegadores só registram Service Worker e permitem instalação via `https://` ou `http://localhost`:

```bash
cd /home/webdev/projetos/fullbody
python3 -m http.server 8080
```

Abra `http://localhost:8080` no navegador.

## Como instalar no celular (HTTPS obrigatório)
Publique esta pasta estática em qualquer hospedagem gratuita com HTTPS:
- **Netlify Drop**: arraste a pasta em https://app.netlify.com/drop
- **Cloudflare Pages** ou **GitHub Pages**: envie os arquivos e ative Pages (sem etapa de build)
- **Vercel**: publique como site estático

Depois abra o link HTTPS no celular:
- **Android (Chrome)**: toque em **Instalar** no topo do app (ou menu `⋮` → *Instalar app*).
- **iPhone (Safari)**: toque em **Compartilhar** → *Adicionar à Tela de Início*.
