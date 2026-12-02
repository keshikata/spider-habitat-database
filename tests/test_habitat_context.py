import sys
from pathlib import Path
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from habitat_context import FLAGS, landscape


class HabitatContextTests(unittest.TestCase):
    def test_satoyama_needs_farm_and_wood_and_excludes_dense_development(self):
        cover = np.zeros((115, 115), dtype=np.uint8)
        cover[:, :60] = 6
        cover[:, 60:] = 3
        empty = np.zeros(cover.shape, dtype=np.uint16)
        self.assertTrue(landscape(cover, empty, empty, (10, 10))[57, 59] & FLAGS["satoyama"])
        self.assertFalse(landscape(cover, empty, empty, (10, 10))[57, 5] & FLAGS["satoyama"])
        cover[:, 45:70] = 2
        self.assertFalse(landscape(cover, empty, empty, (10, 10))[57, 59] & FLAGS["satoyama"])

    def test_marsh_margin_excludes_source_wetland_and_coastal_vegetation(self):
        cover = np.full((120, 120), 5, dtype=np.uint8)
        vegetation = np.zeros(cover.shape, dtype=np.uint16)
        coast = np.zeros_like(vegetation)
        vegetation[99:105, 15:25] = FLAGS["marsh-near"]
        vegetation[99:105, 36:46] = FLAGS["marsh-near"]
        coast[90:, 33:49] = 1
        result = landscape(cover, coast, vegetation, (10, 10))
        self.assertTrue(result[98, 20] & FLAGS["marsh-near"])
        self.assertFalse(result[100, 20] & FLAGS["marsh-near"])
        self.assertFalse(result[98, 42] & FLAGS["marsh-near"])
