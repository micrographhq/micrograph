import cv2,numpy as np
from PIL import Image,ImageOps
im=ImageOps.exif_transpose(Image.open('photos/02.jpg')).convert('RGB').resize((1501,2003),Image.LANCZOS);a=np.asarray(im)[:,:,::-1].copy()
S={'444':cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444,'422':cv2.IMWRITE_JPEG_SAMPLING_FACTOR_422,'420':cv2.IMWRITE_JPEG_SAMPLING_FACTOR_420,'440':cv2.IMWRITE_JPEG_SAMPLING_FACTOR_440,'411':cv2.IMWRITE_JPEG_SAMPLING_FACTOR_411}
for k,v in S.items():
  for prog in(0,1):
    for rst in(0,1,37):
      cv2.imwrite(f'var/s{k}-p{prog}-r{rst}.jpg',a,[cv2.IMWRITE_JPEG_QUALITY,88,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,v,cv2.IMWRITE_JPEG_PROGRESSIVE,prog,cv2.IMWRITE_JPEG_RST_INTERVAL,rst,cv2.IMWRITE_JPEG_OPTIMIZE,1])
im.convert('L').save('var/grey.jpg',quality=90);im.convert('L').save('var/greyprog.jpg',quality=90,progressive=True);im.convert('CMYK').save('var/cmyk.jpg',quality=90)
im.save('var/q100.jpg',quality=100,subsampling=0);im.save('var/rgbkeep.jpg',quality=90,keep_rgb=True)
for w,h in((1,1),(7,3),(17,33),(799,533),(800,600),(801,601),(3000,5),(5,3000),(65,9000)): im.resize((w,h)).save(f'var/z{w}x{h}.jpg',quality=95)
