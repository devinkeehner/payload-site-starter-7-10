import {expect,it} from 'vitest'
import {importArtwork,normalizeArtwork} from './importImage'
it('imports SVG as pixels only',async()=>{
 const data=await normalizeArtwork(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="10" height="10"/></svg>'))
 expect(data.subarray(1,4).toString()).toBe('PNG')
})
it('rejects local addresses and credentials before requesting artwork',async()=>{
 for(const address of ['https://127.0.0.1/a','https://user:pass@example.org','http://example.org/image','https://[::1]/'])await expect(importArtwork(address)).rejects.toThrow()
})
