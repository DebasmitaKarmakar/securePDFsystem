import React, { useState, useEffect, useRef } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { Shield, Printer, X, Loader2, EyeOff, Lock, Key } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn, hashPassword } from '../lib/utils';

// Set worker source — pdfjs-dist v5+ uses .mjs worker bundled locally.
// new URL() lets Vite bundle the worker as an asset so it's always available.
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.mjs',
    import.meta.url
  ).toString();
} catch {
  pdfjsLib.GlobalWorkerOptions.workerSrc = '';
}

interface SecureViewerProps {
  fileUrl: string;
  fileName: string;
  passwordHash: string | null;
  onClose: () => void;
}

export function SecureViewer({ fileUrl, fileName, passwordHash, onClose }: SecureViewerProps) {
  const [loading, setLoading] = useState(true);
  const [isBlurred, setIsBlurred] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(!passwordHash);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<string[]>([]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsBlurred(document.hidden);
    };

    const handleBlur = () => setIsBlurred(true);
    const handleFocus = () => setIsBlurred(false);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    const loadPdf = async () => {
      try {
        setLoading(true);
        const loadingTask = pdfjsLib.getDocument(fileUrl);
        const pdf = await loadingTask.promise;

        const pageUrls: string[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement('canvas');
          const context = canvas.getContext('2d');
          
          if (context) {
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            
            // @ts-ignore - pdfjs types can be tricky across versions
            await page.render({
              canvasContext: context,
              viewport: viewport,
              intent: 'display'
            }).promise;
            
            pageUrls.push(canvas.toDataURL('image/png'));
          }
        }
        setPages(pageUrls);
      } catch (error) {
        console.error('Error loading PDF:', error);
      } finally {
        setLoading(false);
      }
    };

    loadPdf();
  }, [fileUrl, isAuthenticated]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordHash) return;

    const hashed = await hashPassword(passwordInput);
    if (hashed === passwordHash) {
      setIsAuthenticated(true);
      setPasswordError(false);
    } else {
      setPasswordError(true);
      setPasswordInput('');
    }
  };

  const handlePrint = () => {
    if (!isAuthenticated) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>Print - ${fileName}</title>
          <style>
            body { margin: 0; padding: 0; }
            img { width: 100%; height: auto; display: block; page-break-after: always; }
            @media print {
              body { -webkit-print-color-adjust: exact; }
            }
          </style>
        </head>
        <body>
          ${pages.map(url => `<img src="${url}" />`).join('')}
          <script>
            window.onload = () => {
              window.print();
              window.close();
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div 
      className="fixed inset-0 z-50 bg-black flex flex-col select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Header */}
      <div className="h-16 bg-[#141414] border-b border-white/10 flex items-center justify-between px-6 shrink-0">
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5 text-white/60" />
          <span className="text-sm font-medium tracking-tight text-white/80 truncate max-w-[200px] md:max-w-md">
            {fileName}
          </span>
        </div>
        <div className="flex items-center gap-4">
          <button
            onClick={handlePrint}
            disabled={!isAuthenticated}
            className="p-2 hover:bg-white/5 rounded-lg transition-colors text-white/60 hover:text-white disabled:opacity-20"
            title="Print Document"
          >
            <Printer className="w-5 h-5" />
          </button>
          <button
            onClick={onClose}
            className="p-2 hover:bg-white/5 rounded-lg transition-colors text-white/60 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Viewer Area */}
      <div 
        ref={containerRef}
        className={cn(
          "flex-1 overflow-y-auto bg-[#0a0a0a] p-4 md:p-8 flex flex-col items-center gap-8 transition-all duration-500",
          (isBlurred || !isAuthenticated) && "blur-2xl grayscale brightness-50"
        )}
      >
        {!isAuthenticated ? (
          <div className="flex-1" />
        ) : loading ? (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <Loader2 className="w-8 h-8 animate-spin text-white/20" />
            <p className="text-xs uppercase tracking-widest text-white/40 font-bold">Decrypting Secure Document...</p>
          </div>
        ) : (
          pages.map((url, index) => (
            <div 
              key={index} 
              className="relative shadow-2xl bg-white rounded-sm overflow-hidden"
              style={{ maxWidth: '1000px', width: '100%' }}
            >
              <img 
                src={url} 
                alt={`Page ${index + 1}`} 
                className="w-full h-auto pointer-events-none"
                referrerPolicy="no-referrer"
              />
              {/* Invisible Overlay to block long-press/interaction */}
              <div className="absolute inset-0 z-10" />
            </div>
          ))
        )}
      </div>

      {/* Password Prompt Overlay */}
      <AnimatePresence>
        {!isAuthenticated && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 backdrop-blur-md"
          >
            <form onSubmit={handlePasswordSubmit} className="w-full max-w-sm space-y-8 p-8 text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-white/5 border border-white/10 mb-4">
                <Lock className="w-8 h-8 text-white" />
              </div>
              <div className="space-y-2">
                <h2 className="text-3xl font-bold tracking-tighter">PASSWORD REQUIRED</h2>
                <p className="text-white/40 text-sm italic serif">This document is protected by SECURElens' encryption.</p>
              </div>
              
              <div className="space-y-4">
                <div className="relative">
                  <Key className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
                  <input 
                    type="password"
                    autoFocus
                    required
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="Enter document password"
                    className={cn(
                      "w-full bg-white/5 border rounded-xl pl-12 pr-4 py-4 focus:outline-none transition-all",
                      passwordError ? "border-red-500/50" : "border-white/10 focus:border-white/30"
                    )}
                  />
                </div>
                {passwordError && <p className="text-red-400 text-xs font-bold uppercase tracking-widest">Invalid Password</p>}
                <button 
                  type="submit"
                  className="w-full bg-white text-black font-bold py-4 rounded-xl hover:bg-white/90 transition-all active:scale-95"
                >
                  UNLOCK DOCUMENT
                </button>
              </div>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Screenshot Deterrence Overlay */}
      <AnimatePresence>
        {isBlurred && isAuthenticated && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          >
            <div className="text-center space-y-4 p-8">
              <EyeOff className="w-16 h-16 text-white/20 mx-auto" />
              <h2 className="text-2xl font-bold tracking-tighter">CONTENT PROTECTED</h2>
              <p className="text-white/40 text-sm max-w-xs mx-auto italic serif">
                Content is hidden while the window is inactive to prevent unauthorized capture.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Protection Styles */}
      <style dangerouslySetInnerHTML={{ __html: `
        * {
          -webkit-touch-callout: none !important;
          -webkit-user-select: none !important;
          user-select: none !important;
        }
        @media print {
          .no-print { display: none !important; }
        }
      `}} />
    </div>
  );
}
