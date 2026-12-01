import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, ArrowLeft, RotateCw } from 'lucide-react';

interface PlayerErrorBoundaryProps {
  children: ReactNode;
  onClose: () => void;
}

interface PlayerErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class PlayerErrorBoundary extends Component<
  PlayerErrorBoundaryProps,
  PlayerErrorBoundaryState
> {
  state: PlayerErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): PlayerErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erro inesperado ao renderizar o player.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[PlayerErrorBoundary] Exceção capturada no VideoPlayer:', error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090B]/95 px-6 text-[#FAFAFA] backdrop-blur-xl">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121215] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10">
              <AlertCircle className="h-6 w-6 text-red-400" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-white">
              Ocorreu um erro no Player
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
              O player encontrou uma exceção inesperada durante a reprodução e foi protegido para não fechar abruptamente.
            </p>
            <p className="mt-3 break-words rounded-xl border border-white/[0.08] bg-black/50 px-3 py-2 font-mono text-[11px] text-red-300/90">
              {this.state.errorMessage}
            </p>
            <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>Tentar novamente</span>
              </button>
              <button
                type="button"
                onClick={this.props.onClose}
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-medium text-white transition-colors hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Voltar ao catálogo</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
