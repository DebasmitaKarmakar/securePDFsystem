import React, { useState, useEffect, useRef } from 'react';
import { getSupabase } from './lib/supabase';
import { 
  FileText, 
  Upload, 
  Trash2, 
  Eye, 
  LogOut, 
  Plus, 
  ShieldCheck, 
  Clock, 
  HardDrive,
  Search,
  Loader2,
  Lock,
  Unlock,
  Share2
} from 'lucide-react';
import { Auth } from './components/Auth';
import { SecureViewer } from './components/SecureViewer';
import { motion, AnimatePresence } from 'motion/react';
import { hashPassword } from './lib/utils';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';

// Set worker source — pdfjs-dist v5+ ships an ES module worker.
// We use the bundled worker from the package itself via Vite's asset pipeline.
// This avoids all CDN 404 issues regardless of version.
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url
  ).toString();
} catch {
  // Fallback: inline fake worker (slower but functional)
  pdfjsLib.GlobalWorkerOptions.workerSrc = '';
}

interface Document {
  id: string;
  file_name: string;
  storage_path: string;
  file_size: number;
  created_at: string;
  is_copy_disabled: boolean;
  is_edit_disabled: boolean;
  password_hash: string | null;
}

export default function App() {
  const [session, setSession] = useState<any>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<{ url: string; name: string; passwordHash: string | null } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCopyDisabled, setIsCopyDisabled] = useState(true);
  const [isEditDisabled, setIsEditDisabled] = useState(true);
  const [shareLink, setShareLink] = useState<string | null>(null);
  const [lastUploadedDoc, setLastUploadedDoc] = useState<Document | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  // NOTE: storageError banner removed — listBuckets() is blocked by Supabase RLS on free tier
  // The secure-docs bucket is confirmed to exist. Errors surface only on actual upload.
  const [uploadPassword, setUploadPassword] = useState('');
  const [showUploadPassword, setShowUploadPassword] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const supabase = getSupabase();
      
      // Check for shared document in URL
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get('share');
      if (sharedId) {
        handlePublicView(sharedId);
      }

      supabase.auth.getSession().then(({ data: { session } }) => {
        setSession(session);
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        setSession(session);
      });

      return () => subscription.unsubscribe();
    } catch (err: any) {
      setInitError(err.message);
    }
  }, []);

  useEffect(() => {
    if (session) {
      fetchDocuments();
    }
  }, [session]);

  const handlePublicView = async (docId: string) => {
    try {
      setLoading(true);

      // Call the Edge Function — it uses SERVICE_ROLE server-side so
      // unauthenticated visitors can never trigger a 403 from Storage RLS.
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey    = import.meta.env.VITE_SUPABASE_ANON_KEY;

      const res = await fetch(
        `${supabaseUrl}/functions/v1/get-public-pdf`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': anonKey,
            'Authorization': `Bearer ${anonKey}`,
          },
          body: JSON.stringify({ docId }),
        }
      );

      const payload = await res.json();

      if (!res.ok) {
        throw new Error(payload.error ?? 'Failed to load document');
      }

      setViewingDoc({
        url: payload.signedUrl,
        name: payload.fileName,
        passwordHash: payload.passwordHash,
      });
    } catch (error: any) {
      console.error('Public view error:', error);
      alert(`Could not open document: ${error.message}`);
      window.history.replaceState({}, '', window.location.pathname);
    } finally {
      setLoading(false);
    }
  };

  const fetchDocuments = async () => {
    try {
      setLoading(true);
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('documents')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setDocuments(data || []);
    } catch (error) {
      console.error('Error fetching documents:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session?.user) return;

    try {
      setUploading(true);
      const supabase = getSupabase();
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}.${fileExt}`;
      const filePath = `${session.user.id}/${fileName}`;

      // 1. Upload to Storage
      const { error: uploadError } = await supabase.storage
        .from('secure-docs')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      // 2. Insert Metadata
      const passwordHash = uploadPassword ? await hashPassword(uploadPassword) : null;
      
      const { data: newDoc, error: dbError } = await supabase
        .from('documents')
        .insert({
          user_id: session.user.id,
          file_name: file.name,
          storage_path: filePath,
          file_size: file.size,
          mime_type: file.type,
          password_hash: passwordHash,
          is_copy_disabled: isCopyDisabled,
          is_edit_disabled: isEditDisabled,
        })
        .select()
        .single();

      if (dbError) throw dbError;

      setUploadPassword('');
      setShowUploadPassword(false);
      
      // Generate Share Link
      const baseUrl = window.location.origin + window.location.pathname;
      setShareLink(`${baseUrl}?share=${newDoc.id}`);
      setLastUploadedDoc(newDoc);
      
      fetchDocuments();
    } catch (error: any) {
      alert(error.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: Document) => {
    if (!confirm('Are you sure you want to delete this document?')) return;

    try {
      const supabase = getSupabase();
      // Delete from Storage
      await supabase.storage.from('secure-docs').remove([doc.storage_path]);
      
      // Delete from DB
      await supabase.from('documents').delete().eq('id', doc.id);
      
      fetchDocuments();
    } catch (error) {
      console.error('Error deleting document:', error);
    }
  };

  const handleView = async (doc: Document) => {
    try {
      const supabase = getSupabase();
      
      // Attempt to get signed URL
      const { data, error } = await supabase.storage
        .from('secure-docs')
        .createSignedUrl(doc.storage_path, 3600);

      if (error) {
        console.error('Supabase Storage Error:', error);
        alert(`Error accessing document: ${error.message}`);
        return;
      }

      if (!data?.signedUrl) {
        throw new Error('Failed to generate secure access link.');
      }

      setViewingDoc({ url: data.signedUrl, name: doc.file_name, passwordHash: doc.password_hash });
      
      // Log access — fire-and-forget so a 403 never blocks viewing
      supabase.from('access_logs').insert({
        user_id: session.user.id,
        document_id: doc.id,
        action: 'view',
        access_time: new Date().toISOString(),
        device_info: navigator.userAgent,
      }).then(({ error: logErr }) => {
        if (logErr) console.warn('Access log skipped:', logErr.message);
      });
    } catch (error: any) {
      console.error('Error in handleView:', error);
      alert(`System Error: ${error.message}`);
    }
  };

  const handleLogout = async () => {
    const supabase = getSupabase();
    await supabase.auth.signOut();
  };

  const handleShare = async (doc: Document) => {
    const baseUrl = window.location.origin + window.location.pathname;
    setShareLink(`${baseUrl}?share=${doc.id}`);
    setLastUploadedDoc(doc);
  };

  const downloadRegeneratedPdf = async () => {
    if (!lastUploadedDoc) return;
    
    try {
      setIsRegenerating(true);
      const supabase = getSupabase();
      
      console.log('Attempting to regenerate PDF for path:', lastUploadedDoc.storage_path);
      
      // 1. Get the original file
      const { data: storageData, error: storageError } = await supabase.storage
        .from('secure-docs')
        .createSignedUrl(lastUploadedDoc.storage_path, 3600);
        
      if (storageError) {
        console.error('Storage error during regeneration:', storageError);
        throw storageError;
      }
      
      if (!storageData?.signedUrl) {
        throw new Error('Failed to generate a secure link for the file.');
      }
      
      // 2. Load with PDF.js
      const loadingTask = pdfjsLib.getDocument(storageData.signedUrl);
      const pdf = await loadingTask.promise;
      
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'px',
      });
      
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        
        if (context) {
          canvas.height = viewport.height;
          canvas.width = viewport.width;
          
          // @ts-ignore
          await page.render({
            canvasContext: context,
            viewport: viewport,
            intent: 'display'
          }).promise;
          
          const imgData = canvas.toDataURL('image/jpeg', 0.8);
          
          if (i > 1) doc.addPage([viewport.width, viewport.height], 'portrait');
          else doc.setPage(1);
          
          // Set page size to match viewport
          doc.internal.pageSize.width = viewport.width;
          doc.internal.pageSize.height = viewport.height;
          
          doc.addImage(imgData, 'JPEG', 0, 0, viewport.width, viewport.height);
        }
      }
      
      doc.save(`SECURE_${lastUploadedDoc.file_name}`);
    } catch (error: any) {
      console.error('Regeneration error:', error);
      alert('Failed to regenerate PDF: ' + error.message);
    } finally {
      setIsRegenerating(false);
    }
  };

  if (initError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050505] text-white p-4">
        <div className="w-full max-w-md space-y-6 bg-[#141414] p-8 rounded-2xl border border-red-500/20 shadow-2xl text-center">
          <ShieldCheck className="w-16 h-16 text-red-500/50 mx-auto mb-4" />
          <h1 className="text-2xl font-bold tracking-tighter">Configuration Required</h1>
          <p className="text-white/40 text-sm italic serif">
            {initError}
          </p>
          <div className="pt-4">
            <p className="text-[10px] uppercase tracking-widest font-bold text-white/20">
              Please provide your Supabase credentials in the AI Studio Secrets panel.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return <Auth onAuthSuccess={() => {}} />;
  }

  const filteredDocs = documents.filter(doc => 
    doc.file_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-[#050505] text-white font-sans">
      {/* Navigation */}
      <nav className="h-20 border-b border-white/10 flex items-center justify-between px-6 md:px-12 bg-[#050505]/80 backdrop-blur-md sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-white flex items-center justify-center rounded-xl">
            <ShieldCheck className="w-6 h-6 text-black" />
          </div>
          <span className="text-2xl font-bold tracking-tighter">SANJIB</span>
        </div>
        <div className="flex items-center gap-4">
          <button 
            onClick={handleLogout}
            className="flex items-center gap-2 text-xs uppercase tracking-widest font-bold text-white/40 hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden md:inline">Sign Out</span>
          </button>
        </div>
      </nav>



      <main className="max-w-7xl mx-auto px-6 py-12 md:px-12">
        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-16">
          <div className="space-y-2">
            <h1 className="text-5xl md:text-7xl font-bold tracking-tighter leading-none">
              SECURE<br />VAULT
            </h1>
            <p className="text-white/40 italic serif text-lg">Your encrypted document repository.</p>
          </div>
          
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-4">
                <div className="relative group">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20 group-focus-within:text-white/60 transition-colors" />
                  <input 
                    type="text" 
                    placeholder="Search documents..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-white/5 border border-white/10 rounded-full pl-12 pr-6 py-4 w-full sm:w-64 focus:outline-none focus:border-white/30 transition-all"
                  />
                </div>
                
                <div className="flex items-center gap-2 bg-[#141414] border border-white/10 rounded-full px-4 py-2">
                  <Lock className="w-4 h-4 text-white/20" />
                  <input 
                    type="password"
                    placeholder="Optional Password"
                    value={uploadPassword}
                    onChange={(e) => setUploadPassword(e.target.value)}
                    className="bg-transparent text-xs focus:outline-none w-32"
                  />
                </div>

                <label className="cursor-pointer bg-white text-black px-8 py-4 rounded-full font-bold flex items-center justify-center gap-2 hover:bg-white/90 transition-all active:scale-95">
                  {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                  UPLOAD PDF
                  <input type="file" accept=".pdf" onChange={handleUpload} className="hidden" disabled={uploading} />
                </label>
              </div>

              <div className="flex items-center gap-6 px-4">
                <label className="flex items-center gap-2 cursor-pointer group">
                  <input 
                    type="checkbox" 
                    checked={isCopyDisabled} 
                    onChange={(e) => setIsCopyDisabled(e.target.checked)}
                    className="w-4 h-4 rounded border-white/10 bg-white/5 accent-white"
                  />
                  <span className="text-[10px] uppercase tracking-widest font-bold text-white/40 group-hover:text-white transition-colors">Disable Copy</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer group">
                  <input 
                    type="checkbox" 
                    checked={isEditDisabled} 
                    onChange={(e) => setIsEditDisabled(e.target.checked)}
                    className="w-4 h-4 rounded border-white/10 bg-white/5 accent-white"
                  />
                  <span className="text-[10px] uppercase tracking-widest font-bold text-white/40 group-hover:text-white transition-colors">Disable Edit</span>
                </label>
              </div>
            </div>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12">
          <div className="bg-[#141414] p-6 rounded-2xl border border-white/10">
            <div className="flex items-center gap-3 text-white/40 mb-4">
              <FileText className="w-4 h-4" />
              <span className="text-xs uppercase tracking-widest font-bold">Total Files</span>
            </div>
            <div className="text-4xl font-bold tracking-tighter">{documents.length}</div>
          </div>
          <div className="bg-[#141414] p-6 rounded-2xl border border-white/10">
            <div className="flex items-center gap-3 text-white/40 mb-4">
              <HardDrive className="w-4 h-4" />
              <span className="text-xs uppercase tracking-widest font-bold">Storage Used</span>
            </div>
            <div className="text-4xl font-bold tracking-tighter">
              {(documents.reduce((acc, doc) => acc + doc.file_size, 0) / (1024 * 1024)).toFixed(2)} MB
            </div>
          </div>
          <div className="bg-[#141414] p-6 rounded-2xl border border-white/10">
            <div className="flex items-center gap-3 text-white/40 mb-4">
              <Clock className="w-4 h-4" />
              <span className="text-xs uppercase tracking-widest font-bold">Last Upload</span>
            </div>
            <div className="text-4xl font-bold tracking-tighter">
              {documents.length > 0 ? new Date(documents[0].created_at).toLocaleDateString() : 'N/A'}
            </div>
          </div>
        </div>

        {/* Documents List */}
        <div className="space-y-4">
          <div className="grid grid-cols-12 px-6 py-2 text-xs uppercase tracking-widest font-bold text-white/20 hidden md:grid">
            <div className="col-span-6">Document Name</div>
            <div className="col-span-2">Size</div>
            <div className="col-span-2">Date</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>

          <AnimatePresence mode="popLayout">
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-4 text-white/20">
                <Loader2 className="w-8 h-8 animate-spin" />
                <span className="text-xs uppercase tracking-widest font-bold">Loading Repository...</span>
              </div>
            ) : filteredDocs.length === 0 ? (
              <div className="py-20 text-center border-2 border-dashed border-white/5 rounded-3xl">
                <FileText className="w-12 h-12 text-white/5 mx-auto mb-4" />
                <p className="text-white/20 italic serif">No documents found in your vault.</p>
              </div>
            ) : (
              filteredDocs.map((doc) => (
                <motion.div
                  key={doc.id}
                  layout
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="group bg-[#141414] hover:bg-white/5 border border-white/10 rounded-2xl p-6 transition-all cursor-pointer"
                  onClick={() => handleView(doc)}
                >
                  <div className="grid grid-cols-12 items-center gap-4">
                    <div className="col-span-12 md:col-span-6 flex items-center gap-4">
                      <div className="w-12 h-12 bg-white/5 rounded-xl flex items-center justify-center group-hover:bg-white group-hover:text-black transition-colors">
                        <FileText className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="font-bold tracking-tight text-lg truncate max-w-[200px] md:max-w-md">{doc.file_name}</h3>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] uppercase tracking-widest font-bold text-white/20 bg-white/5 px-2 py-0.5 rounded">SECURE</span>
                          {doc.password_hash && <Lock className="w-3 h-3 text-white/20" />}
                          {doc.is_copy_disabled && <span className="text-[10px] uppercase tracking-widest font-bold text-white/20 bg-white/5 px-2 py-0.5 rounded">NO-COPY</span>}
                        </div>
                      </div>
                    </div>
                    <div className="col-span-4 md:col-span-2 text-sm text-white/40 font-mono">
                      {(doc.file_size / 1024).toFixed(1)} KB
                    </div>
                    <div className="col-span-4 md:col-span-2 text-sm text-white/40 font-mono">
                      {new Date(doc.created_at).toLocaleDateString()}
                    </div>
                    <div className="col-span-4 md:col-span-2 flex items-center justify-end gap-2">
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleShare(doc); }}
                        className="p-3 hover:bg-white/10 rounded-xl transition-colors text-white/40 hover:text-white"
                        title="Share Document"
                      >
                        <Share2 className="w-5 h-5" />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleView(doc); }}
                        className="p-3 hover:bg-white/10 rounded-xl transition-colors text-white/40 hover:text-white"
                        title="View Document"
                      >
                        <Eye className="w-5 h-5" />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleDelete(doc); }}
                        className="p-3 hover:bg-red-500/10 rounded-xl transition-colors text-white/40 hover:text-red-400"
                        title="Delete Document"
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Secure Viewer Modal */}
      <AnimatePresence>
        {viewingDoc && (
          <SecureViewer 
            fileUrl={viewingDoc.url} 
            fileName={viewingDoc.name} 
            passwordHash={viewingDoc.passwordHash}
            onClose={() => setViewingDoc(null)} 
          />
        )}
      </AnimatePresence>

      {/* Share Link Modal */}
      <AnimatePresence>
        {shareLink && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 backdrop-blur-md p-6"
          >
            <div className="w-full max-w-lg bg-[#141414] border border-white/10 rounded-3xl p-8 space-y-8 shadow-2xl">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4 border border-white/10">
                  <ShieldCheck className="w-8 h-8 text-white" />
                </div>
                <h2 className="text-3xl font-bold tracking-tighter">DOCUMENT SECURED</h2>
                <p className="text-white/40 italic serif">Your file is now protected in the vault.</p>
              </div>

              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-[10px] uppercase tracking-widest font-bold text-white/40">Option 1: Secure Share Link (Public Access)</label>
                  <div className="flex gap-2">
                    <input 
                      type="text" 
                      readOnly 
                      value={shareLink}
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-xs font-mono focus:outline-none"
                    />
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(shareLink);
                        alert('Link copied to clipboard!');
                      }}
                      className="bg-white text-black px-4 rounded-xl font-bold text-xs hover:bg-white/90 transition-all"
                    >
                      COPY
                    </button>
                  </div>
                  <p className="text-[9px] text-white/20 italic">Recipients can view and print via the secure web viewer, but cannot copy or edit.</p>
                </div>

                <div className="space-y-2 pt-4 border-t border-white/5">
                  <label className="text-[10px] uppercase tracking-widest font-bold text-white/40">Option 2: Regenerated PDF (Flattened)</label>
                  <button 
                    onClick={downloadRegeneratedPdf}
                    disabled={isRegenerating}
                    className="w-full bg-white/5 border border-white/10 text-white font-bold py-4 rounded-xl hover:bg-white/10 transition-all flex items-center justify-center gap-2"
                  >
                    {isRegenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                    {isRegenerating ? 'REGENERATING...' : 'DOWNLOAD RESTRICTED PDF'}
                  </button>
                  <p className="text-[9px] text-white/20 italic">Creates a new PDF where pages are flattened into images. This prevents text selection and editing while allowing printing.</p>
                </div>

                <div className="pt-4 border-t border-white/5">
                  <button 
                    onClick={() => setShareLink(null)}
                    className="w-full py-4 rounded-xl border border-white/10 font-bold text-xs uppercase tracking-widest hover:bg-white/5 transition-all"
                  >
                    DONE
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="py-12 border-t border-white/10 text-center">
        <p className="text-[10px] uppercase tracking-[0.3em] font-bold text-white/20">
          SANJIB SECURE DOCUMENT PLATFORM &copy; 2026
        </p>
      </footer>
    </div>
  );
}
