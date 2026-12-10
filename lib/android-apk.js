const {createHash,verify,constants,X509Certificate}=require('node:crypto');
const {inflateRawSync}=require('node:zlib');
const CERT='594414bd921fbd90924281e49799e2a64e3aa4c2f7aafac189657fe5b1253a19';
const PACKAGE='in.teamsync.portal';
const hash=b=>createHash('sha256').update(b).digest();
const check=(ok)=>{if(!ok)throw Error('Expected a valid TeamSync APK signed with the existing release key.');};
function slice(b,start,end){check(start>=0&&end>=start&&end<=b.length);return b.subarray(start,end);}
function take(b){const n=b.readUInt32LE(0);return [slice(b,4,4+n),b.subarray(4+n)];}
function records(b){const list=[];while(b.length){const [v,r]=take(b);list.push(v);b=r;}return list;}
function zipOffsets(b){
  for(let e=b.length-22;e>=Math.max(0,b.length-65557);e--){
    if(b.readUInt32LE(e)!==0x06054b50||e+22+b.readUInt16LE(e+20)!==b.length)continue;
    const cd=b.readUInt32LE(e+16);
    check(cd>=32&&cd+b.readUInt32LE(e+12)===e&&b.readUInt32LE(e+4)===0);
    return {e,cd};
  }
  check(false);
}
function manifest(b,cd,e){
  let found;
  for(let p=cd;p<e;){
    check(p+46<=e&&b.readUInt32LE(p)===0x02014b50);
    const n=b.readUInt16LE(p+28), next=p+46+n+b.readUInt16LE(p+30)+b.readUInt16LE(p+32);
    check(next<=e);
    if(b.toString('utf8',p+46,p+46+n)==='AndroidManifest.xml'){
      check(!found);
      const offset=b.readUInt32LE(p+42), method=b.readUInt16LE(p+10), size=b.readUInt32LE(p+20);
      check(offset+30<cd&&b.readUInt32LE(offset)===0x04034b50&&size<=1048576);
      const start=offset+30+b.readUInt16LE(offset+26)+b.readUInt16LE(offset+28);
      const raw=slice(b,start,start+size);
      check(start+size<=cd&&(method===0||method===8));
      found=method===0?raw:inflateRawSync(raw,{maxOutputLength:1048576});
    }
    p=next;
  }
  check(found&&found.readUInt16LE(0)===3&&found.readUInt32LE(4)===found.length);
  let strs;
  for(let p=8;p<found.length;){
    const type=found.readUInt16LE(p), hdr=found.readUInt16LE(p+2), size=found.readUInt32LE(p+4);
    check(size>=hdr&&hdr>=8&&p+size<=found.length);
    const c=slice(found,p,p+size);
    if(type===1){
      const count=c.readUInt32LE(8), utf8=c.readUInt32LE(16)&256, start=c.readUInt32LE(20);
      check(hdr+count*4<=size);
      strs=i=>{
        check(i<count);
        let q=start+c.readUInt32LE(hdr+i*4);
        if(utf8){
          q+=c.readUInt8(q)&128?2:1;
          let n=c.readUInt8(q++);
          if(n&128)n=((n&127)<<8)|c.readUInt8(q++);
          return slice(c,q,q+n).toString();
        }
        let n=c.readUInt16LE(q);q+=2;
        if(n&32768){n=(n&32767)*65536+c.readUInt16LE(q);q+=2;}
        return slice(c,q,q+n*2).toString('utf16le');
      };
    }
    if(type===0x102&&strs&&strs(c.readUInt32LE(20))==='manifest'){
      const base=16+c.readUInt16LE(24), step=c.readUInt16LE(26), count=c.readUInt16LE(28), out={};
      check(step>=20&&base+step*count<=size);
      for(let i=0;i<count;i++){
        const a=base+step*i,name=strs(c.readUInt32LE(a+4)), type=c.readUInt8(a+15), val=c.readUInt32LE(a+16);
        if(name==='package'||name==='versionName'||name==='versionCode'||name==='versionCodeMajor'){
          check(!Object.hasOwn(out,name));
          out[name]=type===3?strs(val):type===16||type===17?val:null;
        }
      }
      return out;
    }
    p+=size;
  }
  check(false);
}
function verifyApk(b){
  try{
    const {e,cd}=zipOffsets(b);
    check(b.toString('ascii',cd-16,cd)==='APK Sig Block 42');
    const size=Number(b.readBigUInt64LE(cd-24)), block=cd-size-8;
    check(Number.isSafeInteger(size)&&block>=0&&b.readBigUInt64LE(block)===BigInt(size));
    let v2;
    for(let p=block+8;p<cd-24;){
      const len=Number(b.readBigUInt64LE(p)), end=p+8+len;check(len>=4&&end<=cd-24);
      if(b.readUInt32LE(p+8)===0x7109871a){check(!v2);v2=slice(b,p+12,end);}
      p=end;
    }
    check(v2);
    const [signerList,tail]=take(v2), signers=records(signerList);check(!tail.length&&signers.length===1);
    const [signed,other]=take(signers[0]),[sigs,keyPart]=take(other),[key,keyTail]=take(keyPart);
    const [digests,rest]=take(signed),[certs]=take(rest),[certificate]=take(certs);
    check(!keyTail.length&&hash(certificate).toString('hex')===CERT);
    const publicKey=new X509Certificate(certificate).publicKey;
    check(publicKey.export({type:'spki',format:'der'}).equals(key));
    const signatures=records(sigs), hashes=records(digests);
    check(signatures.map(x=>x.readUInt32LE(0)).join()===hashes.map(x=>x.readUInt32LE(0)).join());
    const sig=signatures.find(x=>[0x0101,0x0103].includes(x.readUInt32LE(0)));check(sig);
    const alg=sig.readUInt32LE(0), [signature,sigTail]=take(sig.subarray(4));
    check(!sigTail.length&&verify('sha256',signed,{key:publicKey,padding:alg===0x0101?constants.RSA_PKCS1_PSS_PADDING:constants.RSA_PKCS1_PADDING,...(alg===0x0101?{saltLength:32}:{})},signature));
    const [expected,digestTail]=take(hashes.find(x=>x.readUInt32LE(0)===alg).subarray(4));
    check(!digestTail.length&&expected.length===32);
    const eocd=Buffer.from(b.subarray(e));eocd.writeUInt32LE(block,16);
    const chunks=[];
    for(const section of [b.subarray(0,block),b.subarray(cd,e),eocd]){
      for(let i=0;i<section.length;i+=1048576){
        const part=section.subarray(i,i+1048576), prefix=Buffer.alloc(5);
        prefix[0]=0xa5;prefix.writeUInt32LE(part.length,1);
        chunks.push(hash(Buffer.concat([prefix,part])));
      }
    }
    const prefix=Buffer.alloc(5);prefix[0]=0x5a;prefix.writeUInt32LE(chunks.length,1);
    check(hash(Buffer.concat([prefix,...chunks])).equals(expected));
    const m=manifest(b,cd,e);
    check(m.package===PACKAGE&&(!Object.hasOwn(m,'versionCodeMajor')||m.versionCodeMajor===0)&&Number.isInteger(m.versionCode)&&m.versionCode>0&&m.versionCode<=2100000000&&typeof m.versionName==='string'&&/^[\w.+-]{1,32}$/.test(m.versionName));
    return {versionCode:m.versionCode,versionName:m.versionName};
  }catch{throw Error('Choose a valid TeamSync APK signed with the existing release key.');}
}
module.exports={verifyApk};
