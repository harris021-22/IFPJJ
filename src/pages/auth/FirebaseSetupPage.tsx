import { Database, KeyRound, Terminal } from 'lucide-react';
import { BRAND } from '../../config/brand';

export function FirebaseSetupPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-4 sm:p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <img
            src="/icons/logo.png"
            alt={BRAND.shortName}
            className="h-14 w-14 rounded-full bg-white object-contain shadow-xs"
          />
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">{BRAND.fullName}</h1>
            <p className="text-sm text-slate-500">Configuração inicial do ambiente Firebase</p>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          As variáveis de ambiente do Firebase (<code>VITE_FIREBASE_*</code>) ainda não foram
          preenchidas neste ambiente. Configure o arquivo <code>.env</code> na raiz do projeto
          para ativar o login, o banco Firestore e o controle de acesso.
        </div>

        <div className="mt-6 space-y-4 text-sm text-slate-700">
          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <p className="font-bold text-slate-900">1. Copie o modelo de variáveis</p>
              <p className="mt-0.5 text-slate-600">
                Duplique <code>.env.example</code> para <code>.env</code> e insira as credenciais
                do app Web criado no Firebase Console.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <p className="font-bold text-slate-900">2. Ative Auth e Firestore</p>
              <p className="mt-0.5 text-slate-600">
                Habilite os provedores <strong>E-mail/Senha</strong> e <strong>Google</strong> no
                Firebase Authentication, crie o banco Cloud Firestore e publique{' '}
                <code>firestore.rules</code> e <code>firestore.indexes.json</code>.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <p className="font-bold text-slate-900">3. Reinicie o servidor</p>
              <p className="mt-0.5 text-slate-600">
                Após salvar o <code>.env</code>, execute <code>npm run dev</code> (ou faça o
                redeploy) e recarregue esta página. Consulte <code>SETUP_DEPLOY.md</code> para o
                passo a passo completo.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
