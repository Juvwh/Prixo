import React, { useState, useEffect } from 'react';
import { PackageCheck, RefreshCw, Trash2, ExternalLink, PlusSquare, Bell, Lock } from 'lucide-react';
import { collection, query, onSnapshot, addDoc, deleteDoc, doc, serverTimestamp, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../firebase/config';
import { useAuth } from '../hooks/useAuth';
import { Toast, ToastMessage } from './Toast';
import { cn } from '../utils/cn';

interface StockWatchDoc {
  id: string;
  userId: string;
  url: string;
  name?: string;
  image?: string | null;
  price?: number | null;
  status?: 'in_stock' | 'out_of_stock';
  statusChangedAt?: string;
  lastChecked?: string;
  lastError?: string | null;
  isChecking?: boolean;
  alertSent?: boolean;
  /** Refus d'accès (403/429) consécutifs. */
  blockedCount?: number;
  /** Suivi suspendu : le site bloque les vérifications automatiques. */
  paused?: boolean;
  createdAt?: any;
}

function formatDateTime(value?: string): string {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : 'jamais';
}

function hostLabel(url: string): string {
  try {
    const u = new URL(url);
    const locale = u.pathname.split('/').filter(Boolean)[0];
    return `${u.hostname.replace(/^www2?\./, '')}${locale && /^[a-z]{2}_[a-z]{2}$/i.test(locale) ? ` · ${locale.split('_')[1].toUpperCase()}` : ''}`;
  } catch {
    return url;
  }
}

export function StockWatch() {
  const { user } = useAuth();
  const [watches, setWatches] = useState<StockWatchDoc[]>([]);
  const [newUrl, setNewUrl] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [notification, setNotification] = useState<ToastMessage | null>(null);
  const notificationTimer = React.useRef<number | undefined>(undefined);

  const showNotification = (message: string, type: ToastMessage['type'] = 'info') => {
    setNotification({ message, type });
    window.clearTimeout(notificationTimer.current);
    notificationTimer.current = window.setTimeout(() => setNotification(null), 4500);
  };

  useEffect(() => () => window.clearTimeout(notificationTimer.current), []);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(db, 'stock_watches'), where('userId', '==', user.uid));
    return onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(d => ({ id: d.id, ...d.data() } as StockWatchDoc));
      docs.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
      setWatches(docs);
    });
  }, [user]);

  const runCheck = async (watchId?: string) => {
    if (!watchId) setIsChecking(true);
    try {
      const check = httpsCallable(functions, 'checkStockWatchesNow');
      const result = await check({ watchId });
      const data = result.data as { message?: string };
      showNotification(data.message || 'Vérification terminée', 'success');
    } catch (err) {
      console.error(err);
      showNotification('Erreur lors de la vérification', 'error');
    } finally {
      if (!watchId) setIsChecking(false);
    }
  };

  const addWatch = async (url: string) => {
    if (!user) return;
    const trimmed = url.trim();
    try {
      new URL(trimmed);
    } catch {
      showNotification('URL invalide', 'error');
      return;
    }
    if (watches.some(w => w.url === trimmed)) {
      showNotification('Cet article est déjà surveillé', 'info');
      return;
    }
    try {
      const ref = await addDoc(collection(db, 'stock_watches'), {
        userId: user.uid,
        url: trimmed,
        name: '',
        alertSent: false,
        isChecking: true,
        lastError: null,
        createdAt: serverTimestamp(),
      });
      setNewUrl('');
      showNotification('Article ajouté, première vérification en cours…', 'success');
      runCheck(ref.id);
    } catch (err) {
      console.error(err);
      showNotification("Erreur lors de l'ajout", 'error');
    }
  };

  const removeWatch = async (id: string) => {
    if (!window.confirm('Arrêter de surveiller cet article ?')) return;
    try {
      await deleteDoc(doc(db, 'stock_watches', id));
    } catch (err) {
      console.error(err);
      showNotification('Erreur lors de la suppression', 'error');
    }
  };

  return (
    <div className="w-full">
      <Toast toast={notification} onDismiss={() => setNotification(null)} />

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-bold text-[#212529] tracking-tight">Retour en stock</h2>
          <p className="text-[#6c757d] mt-2 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Vérifié toutes les 30 minutes. Un e-mail vous est envoyé, à vous seul, dès qu'un article revient.
          </p>
        </div>
        <button
          onClick={() => runCheck()}
          disabled={isChecking || watches.length === 0}
          className="flex items-center px-4 py-2 bg-white border border-gray-200 text-[#212529] text-sm font-medium rounded-xl hover:bg-gray-50 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <RefreshCw className={cn('w-4 h-4 mr-2', isChecking && 'animate-spin')} />
          Vérifier maintenant
        </button>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); addWatch(newUrl); }}
        className="flex flex-col sm:flex-row gap-3 mb-8"
      >
        <input
          type="url"
          required
          value={newUrl}
          onChange={(e) => setNewUrl(e.target.value)}
          placeholder="URL de la page produit"
          className="flex-1 px-4 py-2.5 bg-white border border-[#dee2e6] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#a8d5ba]"
        />
        <button
          type="submit"
          className="flex items-center justify-center px-4 py-2.5 bg-[#212529] text-white text-sm font-medium rounded-xl hover:bg-black transition-colors shadow-md"
        >
          <PlusSquare className="w-4 h-4 mr-2" />
          Surveiller
        </button>
      </form>

      {watches.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-gray-200 shadow-sm px-6">
          <PackageCheck className="w-12 h-12 text-gray-300 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-[#212529]">Aucun article surveillé</h3>
          <p className="text-[#6c757d] mt-2">Collez l'URL d'un article en rupture de stock ci-dessus.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {watches.map((watch) => {
            const inStock = watch.status === 'in_stock';
            const outOfStock = watch.status === 'out_of_stock';
            const paused = watch.paused === true;
            const blocked = paused || (watch.blockedCount ?? 0) > 0;
            return (
              <div key={watch.id} className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
                <div className="flex gap-4 p-4">
                  <div className="w-24 h-24 shrink-0 rounded-xl bg-[#f8f9fa] overflow-hidden flex items-center justify-center">
                    {watch.image ? (
                      <img src={watch.image} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <PackageCheck className="w-8 h-8 text-gray-300" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-[#212529] line-clamp-2" title={watch.name || watch.url}>
                      {watch.name || (blocked ? 'Article non identifié' : 'Article en cours d’identification…')}
                    </h3>
                    <p className="text-xs text-[#6c757d] mt-0.5">{hostLabel(watch.url)}</p>
                    {typeof watch.price === 'number' && (
                      <p className="text-sm font-medium text-[#212529] mt-1">{watch.price.toFixed(2).replace('.', ',')} €</p>
                    )}
                    <span
                      className={cn(
                        'inline-flex items-center mt-2 text-xs font-semibold px-2.5 py-1 rounded-full',
                        paused && 'bg-[#f1f3f5] text-[#495057]',
                        !paused && inStock && 'bg-[#e3f4ea] text-[#2f6b45]',
                        !paused && outOfStock && 'bg-[#f1f3f5] text-[#6c757d]',
                        !paused && !inStock && !outOfStock && (blocked ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700')
                      )}
                    >
                      {paused
                        ? 'Suivi en pause'
                        : inStock
                          ? 'En stock'
                          : outOfStock
                            ? 'Rupture de stock'
                            : blocked
                              ? 'Accès refusé par le site'
                              : 'En attente de vérification'}
                    </span>
                  </div>
                </div>

                {blocked ? (
                  <div className="mx-4 mb-3 text-xs bg-amber-50 text-amber-800 p-2.5 rounded-lg leading-relaxed">
                    Ce site bloque les vérifications automatiques depuis nos serveurs.{' '}
                    {paused
                      ? 'Le suivi est en pause pour ne pas consommer de quota inutilement.'
                      : `Le suivi sera mis en pause s'il reste bloqué.`}{' '}
                    Préférez l'alerte « Me prévenir quand disponible » du site lui-même. Le bouton{' '}
                    <RefreshCw className="w-3 h-3 inline -mt-0.5" /> retente une vérification.
                  </div>
                ) : watch.lastError && (
                  <div className="mx-4 mb-3 text-xs bg-red-50 text-red-600 p-2 rounded-lg">Erreur : {watch.lastError}</div>
                )}

                <div className="mt-auto px-4 py-3 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-2">
                  <span className="text-xs text-gray-400 flex items-center gap-1">
                    {inStock && watch.alertSent && <Bell className="w-3 h-3" />}
                    Vérifié : {formatDateTime(watch.lastChecked)}
                  </span>
                  <div className="flex gap-1">
                    <a
                      href={watch.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 text-gray-500 hover:text-[#212529] hover:bg-white rounded-md"
                      title="Ouvrir la page"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => runCheck(watch.id)}
                      className="p-1.5 text-gray-500 hover:text-[#212529] hover:bg-white rounded-md"
                      title="Vérifier"
                    >
                      <RefreshCw className={cn('w-4 h-4', watch.isChecking && 'animate-spin')} />
                    </button>
                    <button
                      onClick={() => removeWatch(watch.id)}
                      className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-md"
                      title="Arrêter le suivi"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
