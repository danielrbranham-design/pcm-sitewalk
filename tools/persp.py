import sys, numpy as np
from PIL import Image
def persp(src, yaw, pitch=0, hfov=100, W=1000, H=700):
    im=np.asarray(Image.open(src)); h,w=im.shape[:2]
    f=(W/2)/np.tan(np.radians(hfov)/2)
    x,y=np.meshgrid(np.arange(W)-W/2, H/2-np.arange(H))
    d=np.stack([x, np.full_like(x,f), y],-1).astype(float); d/=np.linalg.norm(d,axis=-1,keepdims=True)
    p=np.radians(pitch); cy,sy=np.cos(p),np.sin(p)
    dy=d[...,1]*cy-d[...,2]*sy; dz=d[...,1]*sy+d[...,2]*cy; dx=d[...,0]
    a=np.radians(yaw); X=dx*np.cos(a)+dy*np.sin(a); Y=-dx*np.sin(a)+dy*np.cos(a)
    lon=np.arctan2(X,Y); lat=np.arcsin(np.clip(dz,-1,1))
    u=((lon/(2*np.pi)+0.5)*w).astype(int)%w; v=np.clip(((0.5-lat/np.pi)*h).astype(int),0,h-1)
    return Image.fromarray(im[v,u])
if __name__=='__main__':
    src,out=sys.argv[1],sys.argv[2]; views=[float(a) for a in sys.argv[3:]] or [0,90,180,270]
    tiles=[persp(src,y, 10, 95, 640, 480) for y in views]
    c=Image.new('RGB',(640*2, 480*((len(tiles)+1)//2)))
    for i,t in enumerate(tiles): c.paste(t,((i%2)*640,(i//2)*480))
    c.save(out)
