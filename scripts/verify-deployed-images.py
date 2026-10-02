"""Read-only check of the published catalog and all recovered preview bytes."""
import asyncio
import importlib.util
import json
from pathlib import Path
import httpx

SITE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('image_audit',SITE/'scripts/audit-sticker-images.py')
audit=importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
ROOT='https://sticker-wall.d-a-shahov1.workers.dev'

async def main():
    async with httpx.AsyncClient(timeout=30) as client:
        response=await client.get(ROOT+'/catalog.json')
        response.raise_for_status()
        catalog=response.json()
        assert catalog==json.loads((SITE/'public/catalog.json').read_text())
        response=await client.get(ROOT+'/api/catalog')
        response.raise_for_status()
        data=response.json()
        assert data['catalogTotal']==len(catalog)==21467
        assert len(data['collections'])==27
        target=next(s for s in catalog if s.get('sourceId')=='01F6MYGA9R000F76KNAAV8Z5SG')
        assert target['url'].startswith('/assets/recovered/')
        repaired=[s for s in catalog if s.get('imageSourceUrl')]
        sem=asyncio.Semaphore(16)
        async def check(sticker):
            async with sem:
                response=await client.get(ROOT+sticker['url'])
                response.raise_for_status()
                frame,n=await asyncio.to_thread(audit.visible_frame,response.content)
                assert n==1 and frame.getchannel('A').getbbox()
        await asyncio.gather(*(check(s) for s in repaired))
        by_id={s['id']:s for s in catalog}
        for collection in data['collections']:
            for sticker in collection['preview']:
                assert sticker['url']==by_id[sticker['id']]['url']
        print(json.dumps({'liveCatalog':len(catalog),'cases':len(data['collections']),
                          'recoveredImagesChecked':len(repaired),'FeelsLagMan':'visible','status':'OK'}))

if __name__=='__main__':asyncio.run(main())
