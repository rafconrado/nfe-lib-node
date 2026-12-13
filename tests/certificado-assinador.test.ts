import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Assinador, Danfe } from '../dist/index.js';
import { criarCertificadoTeste } from './helpers.ts';

describe('Certificado, Assinador (XMLDSig) e Danfe (PDF)', () => {
  const cert = criarCertificadoTeste();
  const assinador = new Assinador(cert);

  it('deve extrair PEM, metadados ICP-Brasil e validade do Certificado A1', () => {
    const pem = cert.getPem();
    assert.match(pem.privateKey, /BEGIN RSA PRIVATE KEY|BEGIN PRIVATE KEY/);
    assert.match(pem.certificate, /BEGIN CERTIFICATE/);

    const dados = cert.getDados();
    assert.equal(dados.nomeComum, 'EMPRESA TESTE LTDA:11222333000181');
    assert.equal(dados.cnpjOuCpf, '11222333000181');
    assert.equal(dados.estaValido, true);
    assert.equal(cert.estaValido(), true);
    assert.ok(dados.diasParaVencer >= 29);
  });

  it('deve assinar XML de NF-e, Evento e Inutilização no padrão SEFAZ', () => {
    const xmlNFe =
      '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe53260999999999999999550010000000011847291634" versao="4.00"><ide><cUF>53</cUF></ide></infNFe></NFe>';
    const nfeAssinada = assinador.assinarXmlNFe(xmlNFe);
    assert.match(nfeAssinada, /<Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/);
    assert.match(nfeAssinada, /URI="#NFe53260999999999999999550010000000011847291634"/);

    const xmlEvento =
      '<evento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><infEvento Id="ID2102105326099999999999999955001000000001184729163401"><cOrgao>91</cOrgao></infEvento></evento>';
    const eventoAssinado = assinador.assinarXmlEvento(xmlEvento);
    assert.match(eventoAssinado, /URI="#ID2102105326099999999999999955001000000001184729163401"/);

    const xmlInut =
      '<inutNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><infInut Id="ID53261122233300018155001000000001000000001"><xServ>INUTILIZAR</xServ></infInut></inutNFe>';
    const inutAssinada = assinador.assinarXmlInutilizacao(xmlInut);
    assert.match(inutAssinada, /URI="#ID53261122233300018155001000000001000000001"/);
  });

  it('deve gerar um PDF válido do DANFE a partir do XML da NF-e (incluindo duplicatas e múltiplas páginas)', () => {
    const itensXml = Array.from({ length: 25 }, (_, i) => `<det nItem="${i + 1}"><prod><cProd>${i + 1}</cProd><xProd>PRODUTO TESTE ${i + 1}</xProd><NCM>94039000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>`).join('');
    const xmlNFe = `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe53260999999999999999550010000000011847291634" versao="4.00"><ide><nNF>1</nNF><serie>1</serie><dhEmi>2026-11-14T08:00:00-03:00</dhEmi><tpNF>1</tpNF><natOp>VENDA</natOp></ide><emit><CNPJ>11222333000181</CNPJ><xNome>EMITENTE LTDA</xNome><IE>123456</IE><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><xMun>Brasilia</xMun><UF>DF</UF><CEP>70000000</CEP></enderEmit></emit><dest><CNPJ>99888777000166</CNPJ><xNome>DESTINATARIO LTDA</xNome><enderDest><xLgr>Rua B</xLgr><nro>20</nro><xBairro>Sul</xBairro><xMun>Brasilia</xMun><UF>DF</UF><CEP>70000000</CEP></enderDest></dest>${itensXml}<total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vBCST>0.00</vBCST><vST>0.00</vST><vProd>250.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vIPI>0.00</vIPI><vOutro>0.00</vOutro><vNF>250.00</vNF></ICMSTot></total><transp><modFrete>0</modFrete><veicTransp><placa>ABC1D23</placa><UF>DF</UF><RNTC>12345678</RNTC></veicTransp></transp><cobr><fat><nFat>001</nFat><vLiq>250.00</vLiq></fat><dup><nDup>001</nDup><dVenc>2026-12-15</dVenc><vDup>250.00</vDup></dup></cobr></infNFe></NFe>`;
    const pdf = Danfe.fromXml(xmlNFe);
    assert.ok(Buffer.isBuffer(pdf));
    const pdfStr = pdf.toString('latin1');
    assert.ok(pdfStr.startsWith('%PDF-1.4'));
    assert.match(pdfStr, /\/Count 2/);
    assert.match(pdfStr, /Folha 1\/2/);
    assert.match(pdfStr, /Folha 2\/2/);
    assert.match(pdfStr, /EMITENTE LTDA/);
    assert.match(pdfStr, /PRODUTO TESTE 25/);
    assert.match(pdfStr, /ABC1D23/);
    assert.match(pdfStr, /15\/12\/2026/);
    assert.doesNotMatch(pdfStr, /TOTAL DO IBS \/ CBS \/ IS/);
  });

  describe('Danfe no layout da NT 2026.010 (IBS / CBS / IS)', () => {
    const montarXml = (det: string, total: string, crt = '3') =>
      `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe53261299999999999999550010000000011847291634" versao="4.00"><ide><nNF>1</nNF><serie>1</serie><dhEmi>2026-12-10T08:00:00-03:00</dhEmi><tpNF>1</tpNF><natOp>VENDA</natOp></ide><emit><CNPJ>11222333000181</CNPJ><xNome>EMITENTE LTDA</xNome><IE>123456</IE><CRT>${crt}</CRT></emit>${det}<total>${total}</total><transp><modFrete>9</modFrete></transp></infNFe></NFe>`;

    const icmsTot = '<ICMSTot><vBC>1000.00</vBC><vICMS>180.00</vICMS><vProd>1000.00</vProd><vNF>1000.00</vNF></ICMSTot>';
    const detRtc =
      '<det nItem="1"><prod><cProd>P1</cProd><xProd>PRODUTO RTC</xProd><NCM>94039000</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1000.00</vUnCom><vProd>1000.00</vProd></prod>' +
      '<imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><vBC>1000.00</vBC><pICMS>18.0000</pICMS><vICMS>180.00</vICMS></ICMS00></ICMS>' +
      '<IS><CSTIS>000</CSTIS><cClassTribIS>000001</cClassTribIS><vBCIS>1000.00</vBCIS><pIS>0.5000</pIS><vIS>5.00</vIS></IS>' +
      '<IBSCBS><CST>200</CST><cClassTrib>200001</cClassTrib><gIBSCBS><vBC>1000.00</vBC>' +
      '<gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>1.00</vIBSUF></gIBSUF>' +
      '<gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS>' +
      '<gCBS><pCBS>0.9000</pCBS><gRed><pRedAliq>30.0000</pRedAliq><pAliqEfet>0.6300</pAliqEfet></gRed><vCBS>6.30</vCBS></gCBS>' +
      '</gIBSCBS></IBSCBS></imposto></det>';
    const totaisRtc =
      icmsTot +
      '<ISTot><vIS>5.00</vIS></ISTot>' +
      '<IBSCBSTot><vBCIBSCBS>1000.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>1.00</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>' +
      '<gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>6.30</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS>' +
      '<gMono><vIBSMono>2.50</vIBSMono><vCBSMono>3.50</vCBSMono><vIBSMonoReten>0.00</vIBSMonoReten><vCBSMonoReten>0.00</vCBSMonoReten><vIBSMonoRet>0.00</vIBSMonoRet><vCBSMonoRet>0.00</vCBSMonoRet></gMono></IBSCBSTot>' +
      '<vNFTot>1012.30</vNFTot>';

    it('deve exibir o quadro de totais, a monofasia, o CRT e o vNFTot quando o XML traz IBSCBSTot/ISTot', () => {
      const pdfStr = Danfe.fromXml(montarXml(detRtc, totaisRtc)).toString('latin1');

      assert.match(pdfStr, /TOTAL DO IBS \/ CBS \/ IS/);
      assert.match(pdfStr, /\(VALOR DA CBS\)/);
      assert.match(pdfStr, /\(VALOR DO IBS UF\)/);
      assert.match(pdfStr, /\(VALOR DO IBS MUNICÍPIO\)/);
      assert.match(pdfStr, /\(VALOR DO IMPOSTO SELETIVO\)/);
      assert.match(pdfStr, /\(VALOR DO IBS MONOFÁSICO\)/);
      assert.match(pdfStr, /\(2,50\)/);
      assert.match(pdfStr, /CÓDIGO DO REGIME TRIBUTÁRIO/);
      assert.match(pdfStr, /3 - REGIME NORMAL/);
      assert.match(pdfStr, /\(1012,30\)/, 'V. TOTAL DA NOTA deve usar o vNFTot');

      assert.match(pdfStr, /BASES DE CÁLCULO/);
      assert.match(pdfStr, /VALOR DOS TRIBUTOS/);
      assert.match(pdfStr, /cClassTrib 200001/);
      assert.match(pdfStr, /\(0,63%\)/);
      assert.match(pdfStr, /\(0,10%\)/);
      assert.match(pdfStr, /\(0,50%\)/);
      assert.match(pdfStr, /\(18,00%\)/);
      assert.match(pdfStr, /\(6,30\)/);
    });

    it('deve omitir a linha de monofasia quando não houver gMono', () => {
      const semMono = totaisRtc.replace(/<gMono>.*<\/gMono>/, '');
      const pdfStr = Danfe.fromXml(montarXml(detRtc, semMono)).toString('latin1');
      assert.match(pdfStr, /TOTAL DO IBS \/ CBS \/ IS/);
      assert.doesNotMatch(pdfStr, /MONOFÁSICO/);
    });

    it('deve respeitar a opção layout para forçar o layout novo ou o legado', () => {
      const detLegado = detRtc.replace(/<IS>.*<\/IBSCBS>/, '');
      const xmlSemRtc = montarXml(detLegado, icmsTot, '1');

      const forcadoRtc = Danfe.fromXml(xmlSemRtc, { layout: 'rtc' }).toString('latin1');
      assert.match(forcadoRtc, /TOTAL DO IBS \/ CBS \/ IS/);
      assert.match(forcadoRtc, /1 - SIMPLES NACIONAL/);

      const forcadoLegado = Danfe.fromXml(montarXml(detRtc, totaisRtc), { layout: 'legado' }).toString('latin1');
      assert.doesNotMatch(forcadoLegado, /TOTAL DO IBS \/ CBS \/ IS/);
      assert.doesNotMatch(forcadoLegado, /CÓDIGO DO REGIME TRIBUTÁRIO/);
    });

    it('deve paginar os itens do layout novo sem perder nenhum item', () => {
      const itens = Array.from({ length: 30 }, (_, i) => detRtc.replace('PRODUTO RTC', `PRODUTO RTC ${i + 1}`)).join('');
      const pdfStr = Danfe.fromXml(montarXml(itens, totaisRtc)).toString('latin1');
      const paginas = Number(/\/Count (\d+)/.exec(pdfStr)?.[1]);
      assert.ok(paginas >= 2);
      for (let i = 1; i <= 30; i++) {
        assert.match(pdfStr, new RegExp(`\\(PRODUTO RTC ${i}\\)`));
      }
    });
  });
});
