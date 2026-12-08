import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  History,
  ImagePlus,
  Info,
  Megaphone,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { usePushNotifications } from '../../contexts/PushNotificationsContext';
import { formatDateTimeBR } from '../../lib/dates';
import { callSendCustomPushAnnouncement } from '../../lib/firebase';
import { deleteStorageFileByPath, uploadMuralImage } from '../../lib/media';
import { listPolos } from '../../services/polos';
import {
  getActivePushSubscriptionsStats,
  listMyPushBroadcasts,
  listPushBroadcasts,
} from '../../services/pushNotifications';
import type { Polo, PushAudienceType, PushBroadcast } from '../../types/models';
import { AppShell } from '../../components/layout/AppShell';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeleton, KpiGridSkeleton } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import { useToast } from '../../components/ui/Toast';

export function AdminMessagesPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const { isEnabledOnDevice, enablePush, loading: pushEnabling, sendTestPush, sendingTest } =
    usePushNotifications();

  const isProfessor = userProfile?.role === 'professor';
  const isGlobalManager =
    userProfile?.role === 'admin' || userProfile?.role === 'developer';
  const profPoloIdsKey = (userProfile?.poloIds ?? []).join('|');

  const [polos, setPolos] = useState<Polo[]>([]);
  const [broadcasts, setBroadcasts] = useState<PushBroadcast[]>([]);
  const [stats, setStats] = useState({ devicesCount: 0, usersCount: 0 });
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const [audienceType, setAudienceType] = useState<PushAudienceType>(
    isProfessor ? 'polo' : 'all',
  );
  const [poloId, setPoloId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [url, setUrl] = useState('/mural');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imagePath, setImagePath] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isProfessor && !['polo', 'polo_monitors'].includes(audienceType)) {
      setAudienceType('polo');
    }
  }, [isProfessor, audienceType]);

  const loadData = useCallback(async () => {
    if (!userProfile) return;
    setLoading(true);
    try {
      const [polosList, historyList, pushStats] = await Promise.all([
        listPolos().catch(() => []),
        isGlobalManager
          ? listPushBroadcasts(30).catch(() => [])
          : listMyPushBroadcasts(userProfile.uid, 30).catch(() => []),
        isGlobalManager
          ? getActivePushSubscriptionsStats().catch(() => ({ devicesCount: 0, usersCount: 0 }))
          : Promise.resolve({ devicesCount: 0, usersCount: 0 }),
      ]);

      const scopedPolos = isProfessor
        ? polosList.filter((p) => (userProfile.poloIds ?? []).includes(p.id))
        : polosList;

      setPolos(scopedPolos);
      setBroadcasts(historyList);
      setStats(pushStats);

      setPoloId((prev) => {
        if (prev && scopedPolos.some((p) => p.id === prev)) return prev;
        return scopedPolos[0]?.id ?? '';
      });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userProfile?.uid, isGlobalManager, isProfessor, profPoloIdsKey]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (audienceType === 'polo' && !poloId && polos.length > 0) {
      setPoloId(polos[0].id);
    }
    if (audienceType === 'polo_monitors' && !isProfessor && !poloId && polos.length > 0) {
      setPoloId(polos[0].id);
    }
  }, [audienceType, poloId, polos, isProfessor]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();

    if (cleanTitle.length < 3) {
      showToast('Informe um título com pelo menos 3 caracteres.', 'error');
      return;
    }
    if (cleanBody.length < 3) {
      showToast('Escreva uma mensagem com pelo menos 3 caracteres.', 'error');
      return;
    }
    if (isProfessor && polos.length === 0) {
      showToast('Você ainda não possui nenhum polo vinculado para enviar avisos.', 'error');
      return;
    }
    if (audienceType === 'polo' && !poloId) {
      showToast('Selecione o polo de destino.', 'error');
      return;
    }
    if (audienceType === 'polo_monitors' && !isProfessor && !poloId) {
      showToast('Selecione o polo dos monitores.', 'error');
      return;
    }

    const selectedPoloName = polos.find((p) => p.id === poloId)?.name ?? '';
    const targetSummary =
      audienceType === 'all'
        ? 'todo mundo (todos os membros ativos)'
        : audienceType === 'students'
          ? 'somente alunos'
          : audienceType === 'professors'
            ? 'somente professores'
            : audienceType === 'staff'
              ? 'professores e monitores'
              : audienceType === 'polo_monitors'
                ? selectedPoloName
                  ? `somente os monitores de ${selectedPoloName}`
                  : 'somente os monitores dos seus polos'
                : `somente o polo ${selectedPoloName}`;

    if (
      !window.confirm(
        `Enviar aviso e push agora para ${targetSummary}?\n\nTítulo: ${cleanTitle}\nMensagem: ${cleanBody}`,
      )
    ) {
      return;
    }

    setSending(true);
    try {
      const res = await callSendCustomPushAnnouncement({
        title: cleanTitle,
        body: cleanBody,
        audienceType,
        poloId:
          audienceType === 'polo' || audienceType === 'polo_monitors'
            ? poloId || null
            : null,
        imageUrl,
        imagePath,
        url,
      });
      if (res.sentCount > 0) {
        showToast(
          `Aviso publicado no Mural e enviado para ${res.sentCount} dispositivo(s)!`,
          'success',
        );
      } else {
        showToast(
          `Aviso publicado no Mural para ${res.targetUsersCount} membro(s)! (${res.tokenCount} dispositivo(s) com push ativo no momento.)`,
          'info',
        );
      }
      setTitle('');
      setBody('');
      setImageUrl(null);
      setImagePath(null);
      await loadData();
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao enviar aviso.',
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  const handleNoticePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userProfile) return;

    const previousPath = imagePath;
    setUploadingImage(true);
    try {
      const uploaded = await uploadMuralImage(userProfile.uid, file);
      setImageUrl(uploaded.imageUrl);
      setImagePath(uploaded.imagePath);
      if (previousPath && previousPath !== uploaded.imagePath) {
        void deleteStorageFileByPath(previousPath);
      }
      showToast('Foto anexada ao aviso!', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erro ao enviar foto do aviso.', 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemoveNoticePhoto = () => {
    const currentPath = imagePath;
    setImageUrl(null);
    setImagePath(null);
    if (currentPath) {
      void deleteStorageFileByPath(currentPath);
    }
  };

  if (!userProfile) return null;

  const needsPoloSelect = audienceType === 'polo' || audienceType === 'polo_monitors';
  const disableProfessorSubmit = isProfessor && polos.length === 0;

  const headerActions = (
    <div className="flex flex-wrap gap-2">
      {!isEnabledOnDevice ? (
        <button
          type="button"
          disabled={pushEnabling}
          onClick={() => void enablePush()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#0F172A] px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          <BellRing className="h-4 w-4" />
          {pushEnabling ? 'Ativando...' : 'Ativar Push Neste Aparelho'}
        </button>
      ) : (
        <button
          type="button"
          disabled={sendingTest}
          onClick={() => void sendTestPush()}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5 text-[#C81E1E]" />
          {sendingTest ? 'Enviando teste...' : 'Testar Push em Mim'}
        </button>
      )}
      <button
        type="button"
        onClick={() => void loadData()}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        <RefreshCw className="h-4 w-4" />
        Atualizar
      </button>
    </div>
  );

  const content = (
    <div className="space-y-6">
        <div className="flex items-start gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
          <p>
            {isProfessor ? (
              <>
                Os avisos publicados aqui vão direto para o <strong>Mural de Avisos (por 72h)</strong>{' '}
                e disparam notificação push para os membros do <strong>seu polo</strong> ou somente
                para os <strong>seus monitores</strong>.
              </>
            ) : (
              <>
                Além das mensagens criadas aqui, o sistema envia notificações push automáticas nos{' '}
                <strong>dias de aula (07h, 30 min antes e no início)</strong> e imediatamente sempre
                que um professor ou administrador <strong>cancela a aula do dia</strong>.
              </>
            )}
          </p>
        </div>

        {disableProfessorSubmit ? (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              Você ainda não possui nenhum polo vinculado à sua conta de professor. Peça ao
              Administrador para vinculá-lo a um polo antes de enviar avisos.
            </p>
          </div>
        ) : null}

        {isGlobalManager ? (
          loading ? (
            <KpiGridSkeleton count={3} />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard
                label="Dispositivos com Push Ativo"
                value={String(stats.devicesCount)}
                hint="Celulares e computadores inscritos"
                icon={Smartphone}
                tone="crimson"
              />
              <StatCard
                label="Membros Alcançáveis"
                value={String(stats.usersCount)}
                hint="Contas únicas com notificação liberada"
                icon={Users}
                tone="emerald"
              />
              <StatCard
                label="Mensagens Enviadas"
                value={String(broadcasts.length)}
                hint="Histórico recente de comunicados"
                icon={Megaphone}
              />
            </div>
          )
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Formulário */}
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-2"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Megaphone className="h-5 w-5 text-[#C81E1E]" />
              <h2 className="text-base font-bold text-slate-900">
                {isProfessor ? 'Novo Aviso do Polo' : 'Novo Aviso'}
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                  Destinatários
                </label>
                <select
                  value={audienceType}
                  onChange={(e) => setAudienceType(e.target.value as PushAudienceType)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                >
                  {isGlobalManager ? (
                    <>
                      <option value="all">Todo mundo (todos os membros ativos)</option>
                      <option value="polo">Polo específico (só esse polo)</option>
                      <option value="polo_monitors">Monitores de um polo específico</option>
                      <option value="students">Somente alunos</option>
                      <option value="professors">Somente professores</option>
                      <option value="staff">Professores e monitores</option>
                    </>
                  ) : (
                    <>
                      <option value="polo">Meu polo (alunos e equipe do polo)</option>
                      <option value="polo_monitors">Somente meus monitores</option>
                    </>
                  )}
                </select>
              </div>

              {needsPoloSelect ? (
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                    {isProfessor ? 'Polo de destino' : 'Selecionar Polo'}
                  </label>
                  <select
                    value={poloId}
                    onChange={(e) => setPoloId(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900"
                  >
                    {polos.length === 0 ? (
                      <option value="">Nenhum polo disponível</option>
                    ) : (
                      <>
                        {isProfessor && audienceType === 'polo_monitors' && polos.length > 1 ? (
                          <option value="">Todos os meus polos ({polos.length})</option>
                        ) : null}
                        {polos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                    Abrir tela ao tocar (opcional)
                  </label>
                  <select
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                  >
                    <option value="/mural">Mural de Avisos (Padrão)</option>
                    <option value="/mural?tab=calendario">Calendário de Eventos</option>
                    <option value="/minha-mensalidade">Minha Mensalidade</option>
                    <option value="/professor/horarios">Horários de Aula</option>
                  </select>
                </div>
              )}
            </div>

            {needsPoloSelect ? (
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                  Abrir tela ao tocar (opcional)
                </label>
                <select
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900"
                >
                  <option value="/mural">Mural de Avisos (Padrão)</option>
                  <option value="/mural?tab=calendario">Calendário de Eventos</option>
                  {isGlobalManager ? (
                    <option value="/minha-mensalidade">Minha Mensalidade</option>
                  ) : null}
                  <option value="/professor/horarios">Horários de Aula</option>
                </select>
              </div>
            ) : null}

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase">
                  Título da Notificação *
                </label>
                <span className="tabular-nums text-[11px] text-slate-400">{title.length}/80</span>
              </div>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={80}
                placeholder={
                  audienceType === 'polo_monitors'
                    ? 'Ex: Chegar 15 min antes / Organização do tatame'
                    : 'Ex: Treinão de Sábado / Aviso Importante'
                }
                className="min-h-11 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-900"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 uppercase">
                  Mensagem *
                </label>
                <span className="tabular-nums text-[11px] text-slate-400">{body.length}/240</span>
              </div>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                maxLength={240}
                placeholder={
                  audienceType === 'polo_monitors'
                    ? 'Ex: Pessoal, hoje vamos auxiliar a turma infantil no aquecimento às 18h.'
                    : 'Ex: Neste sábado teremos treino aberto às 09h. Contamos com todos no tatame!'
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-slate-700 uppercase">
                Foto do Aviso (opcional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleNoticePhotoChange(e)}
                className="hidden"
              />
              {imageUrl ? (
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <img
                    src={imageUrl}
                    alt="Prévia da foto do aviso"
                    className="max-h-56 w-full rounded-lg object-cover"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={uploadingImage || sending}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      {uploadingImage ? 'Enviando...' : 'Trocar Foto'}
                    </button>
                    <button
                      type="button"
                      disabled={uploadingImage || sending}
                      onClick={handleRemoveNoticePhoto}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remover
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={uploadingImage || sending}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:border-slate-400 hover:bg-slate-100 disabled:opacity-60"
                >
                  <ImagePlus className="h-4 w-4 text-[#C81E1E]" />
                  {uploadingImage ? 'Comprimindo e enviando...' : 'Anexar Foto / Banner'}
                </button>
              )}
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-3">
              <button
                type="submit"
                disabled={sending || uploadingImage || disableProfessorSubmit}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#C81E1E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#9B1C1C] disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {sending ? 'Enviando...' : 'Enviar Aviso'}
              </button>
            </div>
          </form>

          {/* Pré-visualização */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <h3 className="text-sm font-bold text-slate-900">Prévia no Celular</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Exemplo aproximado de como o aviso aparece na barra de notificações.
            </p>

            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-900 p-4 text-white shadow-sm">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-300">
                <img
                  src="/icons/logo.png"
                  alt="IFPJJ"
                  className="h-4.5 w-4.5 rounded-full bg-white object-contain"
                />
                <span>IFPJJ • Agora</span>
              </div>
              <p className="mt-2 text-sm font-extrabold text-white">
                {title.trim() || 'Título da notificação'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-200">
                {body.trim() || 'Digite a mensagem ao lado para visualizar como o destinatário receberá.'}
              </p>
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="Prévia do banner na notificação"
                  className="mt-3 max-h-40 w-full rounded-xl object-cover"
                />
              ) : null}
            </div>

            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
              Todo aviso publicado aqui aparece automaticamente no <strong>Mural de Avisos</strong>{' '}
              do público selecionado durante <strong>72 horas</strong> e dispara push para quem
              ativou notificações no aparelho.
            </p>
          </div>
        </div>

        {/* Histórico */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-5 w-5 text-slate-700" />
              <h2 className="text-base font-bold text-slate-900">
                {isProfessor
                  ? `Meus Avisos Enviados (${broadcasts.length})`
                  : `Histórico de Avisos Enviados (${broadcasts.length})`}
              </h2>
            </div>
          </div>

          {loading ? (
            <CardSkeleton rows={3} />
          ) : broadcasts.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="Nenhum aviso enviado ainda"
              description="Crie seu primeiro aviso acima para publicar no mural e enviar notificações push."
            />
          ) : (
            <div className="space-y-3">
              {broadcasts.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={`Foto do aviso ${item.title}`}
                          className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                          loading="lazy"
                        />
                      ) : null}
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">{item.title}</p>
                        <p className="mt-1 text-xs text-slate-700">{item.body}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      {item.sentCount} enviado(s)
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span>
                      <strong>Público:</strong> {item.audienceLabel}
                    </span>
                    <span>
                      <strong>Enviado por:</strong> {item.sentByName}
                    </span>
                    <span>
                      <strong>Alcance:</strong> {item.tokenCount} dispositivo(s) ativo(s) de{' '}
                      {item.targetUsersCount} membro(s)
                    </span>
                    <span className="tabular-nums">{formatDateTimeBR(item.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
  );

  if (embedded) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-end">{headerActions}</div>
        {content}
      </div>
    );
  }

  return (
    <AppShell
      title={isProfessor ? 'Enviar Aviso do Polo' : 'Enviar Aviso'}
      subtitle={
        isProfessor
          ? 'Publique avisos no Mural e envie notificações para alunos do seu polo ou para seus monitores'
          : 'Crie avisos personalizados para o Mural e notificações de alunos, polos específicos ou toda a rede'
      }
      actions={headerActions}
    >
      {content}
    </AppShell>
  );
}
