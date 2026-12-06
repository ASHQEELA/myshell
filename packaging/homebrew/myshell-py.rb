class MyshellPy < Formula
  include Language::Python::Virtualenv

  desc "Unix-style shell written in Python, with a full-screen app and a guide called Pip"
  homepage "https://github.com/ASHQEELA/myshell"
  url "https://files.pythonhosted.org/packages/source/m/myshell-py/myshell_py-0.6.0.tar.gz"
  sha256 "5025b02b719ec26a57fb79940b54a8d8177f19f382313ef1d65bf2e6b5235a89"
  license :cannot_represent

  depends_on "python@3.13"
  depends_on "node" => :recommended # the full-screen app needs Node.js 20 or newer

  # Run `brew update-python-resources myshell-py` to fill in the packages below.
  resource "prompt-toolkit" do
    url "https://files.pythonhosted.org/packages/source/p/prompt_toolkit/prompt_toolkit-3.0.48.tar.gz"
    sha256 "REPLACE"
  end

  resource "wcwidth" do
    url "https://files.pythonhosted.org/packages/source/w/wcwidth/wcwidth-0.2.13.tar.gz"
    sha256 "REPLACE"
  end

  def install
    virtualenv_install_with_resources
  end

  test do
    assert_match "hi", shell_output("#{bin}/myshell -c 'echo hi'")
  end
end
