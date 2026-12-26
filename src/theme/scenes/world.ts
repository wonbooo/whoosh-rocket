import { type SceneStyle } from '../gallery';
import { planet, horizon, warp } from './cosmos';
import { geometry, gears, matrix } from './digital';
import { forest, grove } from './garden';
import { ink, aurora, summit } from './landscape';
import { ocean, port, rain } from './water';
import { createWorld } from './shared';
export async function buildWorld(style: SceneStyle, particles: number) {
  // The original star atlas is large and only needed for the constellation scene.
  const stars =
    style.id === 'default'
      ? (await import('./constellations')).constellations
      : undefined;
  const w = createWorld(style, particles);
  try {
    switch (style.id) {
      case 'galaxy':
      case 'eclipse':
      case 'comet':
      case 'lunar':
      case 'solar':
      case 'nebula':
        (await import('./celestial'))[style.id](w);
        break;
      case 'balloon':
      case 'windmill':
      case 'island':
      case 'beacon':
      case 'dunes':
      case 'flock':
        (await import('./pastoral'))[style.id](w);
        break;
      case 'koi':
      case 'lantern':
      case 'bamboo':
      case 'temple':
      case 'festival':
      case 'tea':
        (await import('./east'))[style.id](w);
        break;
      case 'highway':
      case 'train':
      case 'chip':
      case 'portal':
      case 'crystal':
      case 'logistics':
        (await import('./modern'))[style.id](w);
        break;
      case 'ribbon':
      case 'mercury':
      case 'origami':
      case 'vortex':
      case 'helix':
      case 'kaleido':
        (await import('./abstract'))[style.id](w);
        break;
      case 'default':
        stars?.(w);
        break;
      case 'orbit':
        planet(w);
        break;
      case 'lava':
        planet(w, true);
        break;
      case 'horizon':
        horizon(w);
        break;
      case 'warp':
        warp(w);
        break;
      case 'aurora':
        aurora(w);
        break;
      case 'summit':
        summit(w);
        break;
      case 'ink':
        ink(w);
        break;
      case 'port':
        port(w);
        break;
      case 'rain':
        rain(w);
        break;
      case 'jelly':
        ocean(w);
        break;
      case 'sakura':
        grove(w);
        break;
      case 'seasons':
        grove(w, true);
        break;
      case 'forest':
        forest(w);
        break;
      case 'geometry':
        geometry(w);
        break;
      case 'gears':
        gears(w);
        break;
      case 'matrix':
        matrix(w);
        break;
    }
    w.frames.push((_, x, y) => {
      if (style.id !== 'default') {
        w.stage.position.x = x * 0.13;
        w.stage.position.y = -y * 0.085;
        w.hero.rotation.y = 0.052 * x;
        w.hero.rotation.x = 0.03 * y;
      }
    });
    return w;
  } catch (error) {
    w.dispose();
    throw error;
  }
}
