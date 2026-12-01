import { useId } from 'react';
import type { PlatformId } from '../config/platforms';

export type HubLogoId = PlatformId | 'anime' | 'kids';

interface PlatformLogoProps {
  id: HubLogoId;
  className?: string;
}

/**
 * Logos vetoriais SVG individuais com assinatura tipográfica/icônica própria
 * para cada plataforma de streaming, além de Animes e Kids.
 * Usam `currentColor` para transição elegante de branco translúcido (repouso)
 * para a cor oficial da marca no hover/foco/ativo ou no fundo animado.
 */
export function PlatformLogo({ id, className = 'h-7 w-auto' }: PlatformLogoProps) {
  const uid = useId();
  const netflixArchId = `ph-netflix-arch-${uid.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  switch (id) {
    case 'netflix':
      // Tipografia condensada em caixa alta com curvatura clássica na base
      return (
        <svg
          viewBox="0 0 180 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Netflix"
          className={className}
        >
          <defs>
            <clipPath id={netflixArchId}>
              <path d="M0 0 H180 V45 Q90 36 0 45 Z" />
            </clipPath>
          </defs>
          <g clipPath={`url(#${netflixArchId})`}>
            <text
              x="90"
              y="38"
              textAnchor="middle"
              fill="currentColor"
              fontFamily="'Impact', 'Arial Narrow', 'Bebas Neue', sans-serif"
              fontSize="41"
              fontWeight="900"
              letterSpacing="3.2"
              textLength="162"
              lengthAdjust="spacingAndGlyphs"
            >
              NETFLIX
            </text>
          </g>
        </svg>
      );

    case 'max':
      // Tipografia geométrica arredondada em caixa baixa com o ponto característico no 'a'
      return (
        <svg
          viewBox="0 0 148 52"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Max"
          className={className}
        >
          <text
            x="74"
            y="40"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'SF Pro Display', 'Segoe UI', sans-serif"
            fontSize="45"
            fontWeight="800"
            letterSpacing="-1.8"
          >
            max
          </text>
          {/* Ponto característico dentro do bojo do 'a' */}
          <circle cx="77.5" cy="30.5" r="3.4" fill="currentColor" />
        </svg>
      );

    case 'disney':
      // Lettering estilizado fluido + arco orbital luminoso com '+'
      return (
        <svg
          viewBox="0 0 188 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Disney+"
          className={className}
        >
          {/* Arco orbital característico */}
          <path
            d="M18 33 C 42 5, 118 4, 154 27"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            opacity="0.92"
          />
          <circle cx="155" cy="27.5" r="2.2" fill="currentColor" />
          {/* Wordmark Disney estilizado */}
          <text
            x="79"
            y="50"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Georgia', 'Palatino Linotype', 'Times New Roman', serif"
            fontSize="36"
            fontStyle="italic"
            fontWeight="700"
            letterSpacing="0.4"
          >
            Disney
          </text>
          {/* Símbolo '+' nítido */}
          <path
            d="M158 31 V49 M149 40 H167"
            stroke="currentColor"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'prime':
      // Tipografia bold em caixa baixa + seta sorriso curva embaixo
      return (
        <svg
          viewBox="0 0 186 58"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Prime Video"
          className={className}
        >
          <text
            x="93"
            y="31"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'SF Pro Display', 'Segoe UI', sans-serif"
            fontSize="27"
            fontWeight="700"
            letterSpacing="-0.5"
          >
            prime video
          </text>
          {/* Seta curva característica */}
          <path
            d="M42 41 C 74 53, 116 53, 146 41"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d="M137 38 L148 40.5 L143 50"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'apple':
      // Minimalista prateado/vidro: ícone geométrico + 'tv+'
      return (
        <svg
          viewBox="0 0 156 54"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Apple TV+"
          className={className}
        >
          {/* Silhueta estilizada minimalista + folha */}
          <path
            d="M40.5 14.5 C42.2 12.2 43.3 9.4 42.9 6.5 C40.1 6.7 36.8 8.3 35.1 10.6 C33.5 12.6 32.3 15.5 32.8 18.2 C35.9 18.4 38.9 16.7 40.5 14.5 Z"
            fill="currentColor"
          />
          <path
            d="M43.8 19.6 C39.7 19.3 36.2 21.8 34.2 21.8 C32.2 21.8 29.2 19.7 25.9 19.8 C21.6 19.9 17.6 22.3 15.4 26.2 C10.9 34 14.2 45.6 18.6 51.8 C20.7 54.8 23.3 58.2 26.6 58.1 C29.8 58 31.1 56 34.9 56 C38.7 56 39.8 58.1 43.2 58 C46.7 58 48.9 54.9 51 51.9 C53.4 48.4 54.4 45 54.5 44.8 C54.4 44.7 47.7 42.2 47.6 34.5 C47.5 28.1 52.8 25 53.1 24.8 C50.1 20.4 45.4 19.8 43.8 19.6 Z"
            fill="currentColor"
            transform="scale(0.68) translate(18, 6)"
          />
          <text
            x="96"
            y="40"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'SF Pro Display', 'Inter', -apple-system, sans-serif"
            fontSize="36"
            fontWeight="600"
            letterSpacing="-1"
          >
            tv+
          </text>
        </svg>
      );

    case 'paramount':
      // Montanha estilizada com arco de estrelas + wordmark geométrico e '+'
      return (
        <svg
          viewBox="0 0 212 62"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Paramount+"
          className={className}
        >
          {/* Montanha minimalista */}
          <path
            d="M14 42 L28 19 L36 31 L42 23 L54 42 Z"
            fill="currentColor"
            opacity="0.92"
          />
          {/* Arco de estrelas */}
          <circle cx="15" cy="24" r="1.7" fill="currentColor" />
          <circle cx="20" cy="14" r="1.8" fill="currentColor" />
          <circle cx="29" cy="9" r="2" fill="currentColor" />
          <circle cx="39" cy="9" r="2" fill="currentColor" />
          <circle cx="48" cy="14" r="1.8" fill="currentColor" />
          <circle cx="53" cy="24" r="1.7" fill="currentColor" />
          {/* Wordmark Paramount+ */}
          <text
            x="130"
            y="41"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'SF Pro Display', 'Segoe UI', sans-serif"
            fontSize="24"
            fontWeight="700"
            letterSpacing="-0.4"
          >
            Paramount+
          </text>
        </svg>
      );

    case 'hulu':
      // Tipografia bold ultra-larga em caixa baixa
      return (
        <svg
          viewBox="0 0 156 50"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Hulu"
          className={className}
        >
          <text
            x="78"
            y="39"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Arial Black', 'Inter', 'Segoe UI', sans-serif"
            fontSize="43"
            fontWeight="900"
            letterSpacing="1.6"
          >
            hulu
          </text>
        </svg>
      );

    case 'shudder':
      // Tipografia slab/serif marcante com estética de terror/suspense
      return (
        <svg
          viewBox="0 0 198 50"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Shudder"
          className={className}
        >
          <text
            x="99"
            y="36"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Rockwell', 'Georgia', 'Times New Roman', serif"
            fontSize="31"
            fontWeight="900"
            letterSpacing="3.4"
          >
            SHUDDER
          </text>
          {/* Corte dramático sob o wordmark */}
          <path
            d="M20 43 H178 L168 46 H30 Z"
            fill="currentColor"
            opacity="0.7"
          />
        </svg>
      );

    case 'anime':
      // Emblema bilíngue estilizado アニメ / ANIMES
      return (
        <svg
          viewBox="0 0 184 58"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Animes"
          className={className}
        >
          <text
            x="92"
            y="29"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'Meiryo', 'Yu Gothic', sans-serif"
            fontSize="26"
            fontWeight="900"
            letterSpacing="4"
          >
            アニメ
          </text>
          <text
            x="92"
            y="49"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'SF Pro Display', sans-serif"
            fontSize="13"
            fontWeight="800"
            letterSpacing="5.5"
            opacity="0.82"
          >
            ANIMES
          </text>
        </svg>
      );

    case 'kids':
      // Emblema lúdico geométrico KIDS com estrelinha
      return (
        <svg
          viewBox="0 0 164 56"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label="Kids"
          className={className}
        >
          <path
            d="M24 12 L26.4 17.6 L32.5 18.2 L27.9 22.1 L29.3 28 L24 24.8 L18.7 28 L20.1 22.1 L15.5 18.2 L21.6 17.6 Z"
            fill="currentColor"
            opacity="0.92"
          />
          <text
            x="94"
            y="40"
            textAnchor="middle"
            fill="currentColor"
            fontFamily="'Inter', 'SF Pro Rounded', 'Segoe UI', sans-serif"
            fontSize="36"
            fontWeight="900"
            letterSpacing="2.4"
          >
            KIDS
          </text>
        </svg>
      );
  }
}
