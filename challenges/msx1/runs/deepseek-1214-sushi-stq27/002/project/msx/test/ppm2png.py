import struct,zlib,sys
src=sys.argv[1]; dst=sys.argv[2]
d=open(src,'rb').read(); px=d[d.index(b'255\n')+4:]
W,H=256,192
raw=b''.join(b'\x00'+px[y*W*3:(y+1)*W*3] for y in range(H))
def chunk(t,dd): return struct.pack('>I',len(dd))+t+dd+struct.pack('>I',zlib.crc32(t+dd)&0xffffffff)
open(dst,'wb').write(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',W,H,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))
