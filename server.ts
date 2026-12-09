import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'oculus-visualizer' });
  });

  app.post('/api/compose-waypoint', async (req, res) => {
    try {
      const promptInput = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const audioMood = typeof req.body?.audioMood === 'string' ? req.body.audioMood.trim() : 'ambient electronic';
      const preferredPortal = typeof req.body?.portalShape === 'string' ? req.body.portalShape.trim() : 'auto';

      if (!promptInput || promptInput.length < 3) {
        res.status(400).json({ error: 'Please describe the landscape or atmosphere you want to compose.' });
        return;
      }

      const ai = getGeminiClient();

      const systemInstruction = [
        'You are a creative director and WebGL shader choreographer for Oculus, an infinite-zoom audiovisual waypoint visualizer.',
        'Given a landscape description and musical mood, compose a cohesive WebGL procedural scene-graph waypoint.',
        'Choose harmonious, atmospheric, gallery-grade hex colors (avoid garish neon magenta/cyan clichés unless explicitly requested).',
        'Keep title concise (2-4 words), subtitle poetic (2-4 words), and atmosphericNote to 1 evocative sentence (under 24 words).',
        'Ensure portalCenter x is between 0.44 and 0.56, y is between 0.45 and 0.58, and portalRadius is between 0.11 and 0.18.',
      ].join(' ');

      const userPrompt = `Compose a procedural WebGL landscape waypoint for: "${promptInput}". Musical accompaniment context: "${audioMood}". Preferred portal shape: "${preferredPortal}".`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING, description: 'Concise 2-4 word scene title' },
              subtitle: { type: Type.STRING, description: 'Poetic location or atmosphere subtitle' },
              atmosphericNote: { type: Type.STRING, description: 'One evocative sentence describing how the landscape reacts to music' },
              shaderStyle: {
                type: Type.STRING,
                description: 'One of: fjord, cavern, monolith, archipelago, nebula, aurora_ridge, crystalline_ocean, volcanic_basin',
              },
              portalShape: {
                type: Type.STRING,
                description: 'One of: circle, arch, rect, eclipse',
              },
              portalCenterX: { type: Type.NUMBER, description: 'Normalized center X between 0.44 and 0.56' },
              portalCenterY: { type: Type.NUMBER, description: 'Normalized center Y between 0.45 and 0.58' },
              portalRadius: { type: Type.NUMBER, description: 'Normalized radius between 0.11 and 0.18' },
              skyTop: { type: Type.STRING, description: 'Hex color for upper sky' },
              skyHorizon: { type: Type.STRING, description: 'Hex color for horizon glow' },
              terrainPrimary: { type: Type.STRING, description: 'Hex color for foreground silhouettes' },
              terrainRim: { type: Type.STRING, description: 'Hex color for atmospheric rim lighting' },
              accentGlow: { type: Type.STRING, description: 'Hex color for portal harmonic halo' },
              fogColor: { type: Type.STRING, description: 'Hex color for depth fog' },
              bassDisplacement: { type: Type.NUMBER, description: 'Weight 0.3 to 1.2' },
              midWaveSpeed: { type: Type.NUMBER, description: 'Weight 0.3 to 1.2' },
              trebleShimmer: { type: Type.NUMBER, description: 'Weight 0.3 to 1.2' },
              zoomAcceleration: { type: Type.NUMBER, description: 'Weight 0.7 to 1.3' },
              parallaxDepth: { type: Type.NUMBER, description: 'Weight 0.5 to 1.1' },
              mistDensity: { type: Type.NUMBER, description: 'Weight 0.2 to 0.85' },
            },
            required: [
              'title',
              'subtitle',
              'atmosphericNote',
              'shaderStyle',
              'portalShape',
              'portalCenterX',
              'portalCenterY',
              'portalRadius',
              'skyTop',
              'skyHorizon',
              'terrainPrimary',
              'terrainRim',
              'accentGlow',
              'fogColor',
              'bassDisplacement',
              'midWaveSpeed',
              'trebleShimmer',
              'zoomAcceleration',
              'parallaxDepth',
              'mistDensity',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      const allowedStyles = new Set([
        'fjord',
        'cavern',
        'monolith',
        'archipelago',
        'nebula',
        'aurora_ridge',
        'crystalline_ocean',
        'volcanic_basin',
      ]);
      const allowedPortals = new Set(['circle', 'arch', 'rect', 'eclipse']);
      const clamp = (val: unknown, min: number, max: number, fallback: number) => {
        const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
        return Math.min(max, Math.max(min, n));
      };
      const cleanHex = (val: unknown, fallback: string) =>
        typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : fallback;

      const resolvedPortal =
        preferredPortal !== 'auto' && allowedPortals.has(preferredPortal)
          ? preferredPortal
          : allowedPortals.has(parsed.portalShape)
            ? parsed.portalShape
            : 'circle';

      const composed = {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Composed Horizon',
        subtitle: typeof parsed.subtitle === 'string' && parsed.subtitle.trim() ? parsed.subtitle.trim() : 'Procedural Terrain',
        atmosphericNote:
          typeof parsed.atmosphericNote === 'string' && parsed.atmosphericNote.trim()
            ? parsed.atmosphericNote.trim()
            : 'Synthesized horizon sculpted dynamically from your musical spectrum.',
        shaderStyle: allowedStyles.has(parsed.shaderStyle) ? parsed.shaderStyle : 'aurora_ridge',
        portalShape: resolvedPortal,
        portalCenter: {
          x: clamp(parsed.portalCenterX, 0.44, 0.56, 0.5),
          y: clamp(parsed.portalCenterY, 0.45, 0.58, 0.52),
        },
        portalRadius: clamp(parsed.portalRadius, 0.11, 0.18, 0.14),
        palette: {
          skyTop: cleanHex(parsed.skyTop, '#121926'),
          skyHorizon: cleanHex(parsed.skyHorizon, '#C98F5B'),
          terrainPrimary: cleanHex(parsed.terrainPrimary, '#0F131A'),
          terrainRim: cleanHex(parsed.terrainRim, '#79B3A9'),
          accentGlow: cleanHex(parsed.accentGlow, '#E2B86B'),
          fogColor: cleanHex(parsed.fogColor, '#18212E'),
        },
        reactivity: {
          bassDisplacement: clamp(parsed.bassDisplacement, 0.3, 1.2, 0.75),
          midWaveSpeed: clamp(parsed.midWaveSpeed, 0.3, 1.2, 0.7),
          trebleShimmer: clamp(parsed.trebleShimmer, 0.3, 1.2, 0.8),
          zoomAcceleration: clamp(parsed.zoomAcceleration, 0.7, 1.3, 1.0),
          parallaxDepth: clamp(parsed.parallaxDepth, 0.5, 1.1, 0.85),
          mistDensity: clamp(parsed.mistDensity, 0.2, 0.85, 0.5),
        },
      };

      res.json({ waypoint: composed });
    } catch (error) {
      console.error('Error composing waypoint:', error);
      const message = error instanceof Error ? error.message : 'Failed to compose AI waypoint.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Oculus server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
