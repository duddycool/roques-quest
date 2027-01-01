import unittest
import os
import struct
import re

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'frontend')

def png_size(path):
    with open(path, 'rb') as f:
        sig = f.read(8)
        assert sig == b'\x89PNG\r\n\x1a\n', f'Not a PNG: {path}'
        length, ctype = struct.unpack('>I4s', f.read(8))
        assert ctype == b'IHDR', f'Missing IHDR: {path}'
        w, h = struct.unpack('>II', f.read(8))
        return w, h

class TestAssetsAndStructure(unittest.TestCase):
    def test_phaser_vendored_locally(self):
        self.assertTrue(os.path.isfile(os.path.join(ROOT, 'vendor/phaser/phaser.min.js')))
        self.assertTrue(os.path.isfile(os.path.join(ROOT, 'vendor/phaser/LICENSE.md')))

    def test_no_runtime_cdn_in_html(self):
        with open(os.path.join(ROOT, 'index.html'), encoding='utf-8') as f:
            html = f.read()
        self.assertNotIn('http://', html)
        self.assertNotIn('https://', html)
        self.assertIn('./vendor/phaser/phaser.min.js', html)

    def test_sprite_dimensions(self):
        expected = {
            'assets/sprites/roque.png': (384, 48),
            'assets/sprites/roque_diamond.png': (384, 48),
            'assets/sprites/dad.png': (224, 56),
            'assets/sprites/villager.png': (192, 48),
            'assets/sprites/dog.png': (192, 40),
            'assets/sprites/cat.png': (160, 36),
            'assets/sprites/parrot.png': (176, 40),
            'assets/sprites/enemy_green.png': (176, 44),
            'assets/sprites/enemy_purple.png': (176, 44),
            'assets/sprites/enemy_red.png': (176, 44),
            'assets/sprites/boss_king.png': (384, 92),
            'assets/sprites/nugget.png': (18, 16),
            'assets/sprites/deco_house.png': (96, 72),
            'assets/sprites/deco_sakura.png': (88, 88),
            'assets/sprites/deco_pine.png': (64, 80),
            'assets/sprites/deco_crystal.png': (52, 56),
            'assets/ui/heart_full.png': (16, 14),
            'assets/ui/heart_empty.png': (16, 14),
            'assets/ui/heart_diamond.png': (16, 14),
            'assets/ui/icon-192.png': (192, 192),
            'assets/ui/icon-512.png': (512, 512),
        }
        for rel, dims in expected.items():
            full = os.path.join(ROOT, rel)
            self.assertTrue(os.path.isfile(full), f'Missing {rel}')
            self.assertEqual(png_size(full), dims, f'Wrong size for {rel}')

    def test_tilesets_and_backgrounds(self):
        for theme in ('village', 'forest', 'mountain', 'canopy', 'cave', 'castle'):
            self.assertEqual(png_size(os.path.join(ROOT, f'assets/tiles/tiles_{theme}.png')), (128, 32))
            self.assertEqual(png_size(os.path.join(ROOT, f'assets/bg/bg_{theme}.png')), (480, 270))

    def test_sw_caches_all_assets(self):
        with open(os.path.join(ROOT, 'sw.js'), encoding='utf-8') as f:
            sw = f.read()
        for rel in re.findall(r"'\./([^']+)'", sw):
            if rel == '':
                continue
            self.assertTrue(os.path.exists(os.path.join(ROOT, rel)), f'sw.js references missing file: {rel}')

    def test_six_levels_present(self):
        with open(os.path.join(ROOT, 'src/levels/levelData.js'), encoding='utf-8') as f:
            code = f.read()
        for i in range(1, 7):
            self.assertIn(f'function buildLevel{i}()', code)
        for i in range(1, 7):
            self.assertEqual(code.count(f"'c{i}-"), 3, f'Level {i} should have 3 optional chests')

if __name__ == '__main__':
    unittest.main()
