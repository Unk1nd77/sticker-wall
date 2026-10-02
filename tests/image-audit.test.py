import importlib.util
import io
from pathlib import Path
import unittest
from PIL import Image, ImageDraw

spec=importlib.util.spec_from_file_location('image_audit',Path(__file__).resolve().parents[1]/'scripts/audit-sticker-images.py')
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

def webp(image,**kwargs):
    out=io.BytesIO()
    image.save(out,'WEBP',lossless=True,**kwargs)
    return out.getvalue()

class ImageAuditTests(unittest.TestCase):
    def test_transparent_static_is_empty(self):
        with self.assertRaises(ValueError):audit.visible_frame(webp(Image.new('RGBA',(128,128))))
    def test_uniform_background_is_empty(self):
        with self.assertRaises(ValueError):audit.visible_frame(webp(Image.new('RGBA',(128,128),'white')))
    def test_visible_frame_in_middle_of_animation(self):
        empty=Image.new('RGBA',(128,128))
        visible=empty.copy()
        ImageDraw.Draw(visible).rectangle((20,20,90,90),fill='green')
        frame,n=audit.visible_frame(webp(empty,save_all=True,append_images=[empty,visible,empty],duration=100,loop=0))
        self.assertGreater(n,1)
        self.assertIsNotNone(frame.getchannel('A').getbbox())
    def test_recovered_reported_sticker_is_visible(self):
        path=audit.SITE/'public/assets/recovered/7tv_01F6MYGA9R000F76KNAAV8Z5SG.webp'
        frame,n=audit.visible_frame(path.read_bytes())
        self.assertEqual(n,1)
        self.assertIsNotNone(frame.getchannel('A').getbbox())

if __name__=='__main__':unittest.main()
